using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Windows.Devices.Power;
using Windows.System.Power;

namespace Winii;

/// <summary>The device's own battery: how full it is, how long it has, its health, and Windows' energy saver.</summary>
public static class Charge
{
    [StructLayout(LayoutKind.Sequential)] struct Status { public byte Line, Flag, Percent, Saver; public int Left, Full; }
    [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out Status s);
    [DllImport("powrprof.dll")] static extern uint PowerGetActiveScheme(IntPtr key, out IntPtr scheme);
    [DllImport("powrprof.dll")] static extern uint PowerSetActiveScheme(IntPtr key, IntPtr scheme);
    [DllImport("powrprof.dll")] static extern uint PowerReadDCValueIndex(IntPtr key, IntPtr scheme, in Guid group, in Guid setting, out uint value);
    [DllImport("powrprof.dll")] static extern uint PowerWriteDCValueIndex(IntPtr key, IntPtr scheme, in Guid group, in Guid setting, uint value);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
    static readonly Guid Group = new("de830923-a562-41af-a086-e3a2c6bad2da"), Level = new("e69653ca-cf7f-4f05-aa73-cb833fa90ad4"); // Windows' energy saver, and the charge it comes on at

    /// <summary>Null when there's no battery. Times are in minutes, power in watts and sizes in watt-hours, each null when the battery doesn't say.</summary>
    public static object? Read()
    {
#if DEBUG
        if (Fake() is { } f) return f;
#endif
        if (!GetSystemPowerStatus(out var s) || (s.Flag & 128) != 0 || s.Percent > 100) return null;
        double? rate = null, now = null, full = null, design = null; var charging = (s.Flag & 8) != 0;
        try { var r = Battery.AggregateBattery.GetReport(); rate = r.ChargeRateInMilliwatts / 1000.0; now = r.RemainingCapacityInMilliwattHours / 1000.0; full = r.FullChargeCapacityInMilliwattHours / 1000.0; design = r.DesignCapacityInMilliwattHours / 1000.0; charging = r.Status == BatteryStatus.Charging; }
        catch (Exception ex) when (ex is COMException or UnauthorizedAccessException) { Debug.WriteLine(ex); }
        var plugged = s.Line == 1; double? left = plugged ? null : s.Left > 0 ? s.Left / 60.0 : rate < -.1 && now > 0 ? now / -rate * 60 : null, until = charging && rate > .1 && full > now ? (full - now) / rate * 60 : null;
        return new { percent = (int)s.Percent, plugged, charging, left, until, watts = rate, now, full, design, saving = s.Saver == 1, saver = SaverLevel() >= 100 };
    }

    /// <summary>The charge Windows starts saving power at while unplugged.</summary>
    public static int SaverLevel() { if (PowerGetActiveScheme(0, out var plan) != 0) return -1; try { return PowerReadDCValueIndex(0, plan, Group, Level, out var v) == 0 ? (int)v : -1; } finally { LocalFree(plan); } }

    public static void SetSaverLevel(int level)
    {
#if DEBUG
        if (Fake() is { } f) { f["saver"] = level >= 100; f["saving"] = level >= 100 && f["plugged"]?.GetValue<bool>() != true; System.IO.File.WriteAllText(FakeFile!, f.ToJsonString()); } // test builds never touch the PC
#else
        if (PowerGetActiveScheme(0, out var plan) != 0) throw new Exception("Windows wouldn't change power saving");
        try { if (PowerWriteDCValueIndex(0, plan, Group, Level, (uint)Math.Clamp(level, 0, 100)) != 0 || PowerSetActiveScheme(0, plan) != 0) throw new Exception("Windows wouldn't change power saving"); } finally { LocalFree(plan); }
#endif
    }

#if DEBUG
    static string? FakeFile => Environment.GetEnvironmentVariable("WINII_BATTERY");
    static JsonObject? Fake() => FakeFile is { } p && System.IO.File.Exists(p) ? JsonNode.Parse(System.IO.File.ReadAllText(p)) as JsonObject : null;
#endif
}
