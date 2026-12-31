using System.IO;
using System.Runtime.InteropServices;

namespace Winii;

/// <summary>Reads controllers even while a game is in front, which Winii's own pages can't do.</summary>
public static class Pads
{
    [StructLayout(LayoutKind.Sequential)] struct State { public uint Packet; public ushort Buttons; public byte LT, RT; public short LX, LY, RX, RY; }
    [StructLayout(LayoutKind.Sequential)] struct Battery { public byte Type, Level; }
    [DllImport("xinput1_4.dll")] static extern uint XInputGetState(uint slot, out State s);
    [DllImport("xinput1_4.dll")] static extern uint XInputGetBatteryInformation(uint slot, byte what, out Battery b);

    public const int Up = 1, Down = 2, Left = 4, Right = 8, Start = 16, Back = 32, A = 0x1000, B = 0x2000;
    static readonly DateTime[] Missing = new DateTime[4]; // looking at an empty slot is slow, so those are only tried now and then

#if DEBUG
    static string[]? Fake => Environment.GetEnvironmentVariable("WINII_PADS") is { } f ? File.Exists(f) ? File.ReadAllText(f).Trim().Split(' ') : new[] { "0", "1", "3" } : null; // buttons, battery kind, battery level
#endif

    /// <summary>Every button held down on any controller. The left stick counts as the arrows.</summary>
    public static int Held()
    {
#if DEBUG
        if (Fake is { } f) return Convert.ToInt32(f[0], 16);
#endif
        var all = 0;
        for (uint i = 0; i < 4; i++)
        {
            if (Missing[i] > DateTime.UtcNow) continue; if (XInputGetState(i, out var s) != 0) { Missing[i] = DateTime.UtcNow.AddSeconds(3); continue; }
            all |= s.Buttons; const int far = 18000; if (s.LY > far) all |= Up; if (s.LY < -far) all |= Down; if (s.LX < -far) all |= Left; if (s.LX > far) all |= Right;
        }
        return all;
    }

    /// <summary>Each connected controller's battery: wired, unknown, or how full from 0 (nearly empty) to 3 (full).</summary>
    public static List<(int Slot, string Kind, int Level)> Batteries()
    {
#if DEBUG
        if (Fake is { } f) return new() { (0, f[1] == "1" ? "wired" : "battery", int.Parse(f[2])) };
#endif
        var all = new List<(int, string, int)>();
        for (uint i = 0; i < 4; i++) if (XInputGetState(i, out _) == 0) all.Add(XInputGetBatteryInformation(i, 0, out var b) != 0 || b.Type is 0 or 255 ? ((int)i, "unknown", -1) : b.Type == 1 ? ((int)i, "wired", 3) : ((int)i, "battery", b.Level));
        return all;
    }
    /// <summary>Raised when a controller comes or goes.</summary>
    public static event Action? Changed;
    static bool _told;

    /// <summary>Every controller Windows knows, by its maker and model numbers. The battery is only there for ones that report it to Windows.</summary>
    public static List<(string Vendor, string Product, string Name, string Kind, int Level)> Everything()
    {
#if DEBUG
        if (Fake != null) return new();
#endif
        try
        {
            if (!_told) { _told = true; Windows.Gaming.Input.RawGameController.RawGameControllerAdded += (_, _) => Changed?.Invoke(); Windows.Gaming.Input.RawGameController.RawGameControllerRemoved += (_, _) => Changed?.Invoke(); }
            return Windows.Gaming.Input.RawGameController.RawGameControllers.Select(c =>
            {
                var kind = "unknown"; var level = -1; if (c.TryGetBatteryReport() is { } b)
                    if (b.Status == Windows.System.Power.BatteryStatus.Charging || !c.IsWireless && b.Status == Windows.System.Power.BatteryStatus.Idle) (kind, level) = ("wired", 3);
                    else if (b.RemainingCapacityInMilliwattHours is { } left && b.FullChargeCapacityInMilliwattHours is > 0 and var full) (kind, level) = ("battery", (left * 100 / full) switch { < 10 => 0, < 35 => 1, < 70 => 2, _ => 3 });
                return (c.HardwareVendorId.ToString("x4"), c.HardwareProductId.ToString("x4"), c.DisplayName ?? "", kind, level);
            }).ToList();
        }
        catch (Exception ex) when (ex is COMException or InvalidOperationException) { return new(); }
    }
    public static string Words(string kind, int level) => kind == "wired" ? "Plugged in" : kind == "unknown" ? "Battery not reported" : level switch { 0 => "Battery nearly empty", 1 => "Battery low", 2 => "Battery medium", _ => "Battery full" };
}
