using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Winii;

/// <summary>How bright the displays are, and Windows' night light.</summary>
public static class Light
{
    public record Screen(string Id, string Name, int Level, bool Shaded);

    delegate bool Each(IntPtr monitor, IntPtr dc, IntPtr box, IntPtr data);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Real { public IntPtr Handle; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Name; }
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, Each each, IntPtr data);
    [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr m, out uint n);
    [DllImport("dxva2.dll")] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr m, uint n, [Out] Real[] all);
    [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitor(IntPtr h);
    [DllImport("dxva2.dll")] static extern bool GetMonitorBrightness(IntPtr h, out uint least, out uint now, out uint most);
    [DllImport("dxva2.dll")] static extern bool SetMonitorBrightness(IntPtr h, uint level);

    static readonly object Turn = new(); // monitors answer one question at a time

    [StructLayout(LayoutKind.Sequential)] public struct Box { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct Info { public int Size; public Box All, Work; public uint Flags; }
    [DllImport("user32.dll")] static extern bool GetMonitorInfoW(IntPtr m, ref Info i);

    /// <summary>Displays that don't listen to apps, and how light Winii keeps the picture on them instead.</summary>
    public static readonly System.Collections.Concurrent.ConcurrentDictionary<string, int> Shades = new();

    /// <summary>Every display, each from 0 to 100. A laptop's own screen goes through Windows, others through their cable, and ones that don't listen are shaded by Winii.</summary>
    public static List<Screen> All()
    {
#if DEBUG
        if (Fake is { } f) return f["screens"]!.AsArray().Select((x, i) => new Screen("m" + i, $"Display {i + 1}", Shades.TryGetValue("m" + i, out var d) ? d : x!.GetValue<int>(), Shades.ContainsKey("m" + i))).ToList();
#endif
        lock (Turn)
        {
            var all = new List<Screen>(); var own = Own(); if (own != null) all.Add(new("own", "Built-in display", own.Value, false)); var at = 0;
            foreach (var m in Monitors())
            {
                var id = "m" + at++; int? level = null; if (!Shades.ContainsKey(id)) Ask(m, (_, least, now, most) => level = (int)Math.Round((now - least) * 100.0 / (most - least)));
                if (level == null && own != null && !Shades.ContainsKey(id)) { own = null; continue; } // the built-in one, which is already there
                all.Add(new(id, "", level ?? Shades.GetValueOrDefault(id, 100), level == null));
            }
            var others = all.Count(s => s.Id != "own"); var n = 0; return all.Select(s => s.Id == "own" ? s : s with { Name = others == 1 ? all.Count == 1 ? "Display" : "Other display" : "Display " + ++n }).ToList();
        }
    }

    /// <summary>Returns true when the display turned out not to listen, so Winii shades it from now on.</summary>
    public static bool Set(string id, int level)
    {
        level = Math.Clamp(level, 0, 100); if (Shades.ContainsKey(id)) { Shades[id] = level; return false; }
#if DEBUG
        if (Fake is { } f) { if (f["deaf"]?.GetValue<bool>() == true) { Shades[id] = level; return true; } f["screens"]![int.Parse(id[1..])] = level; Keep(f); } return false; // test builds never touch the PC
#else
        lock (Turn)
        {
            if (id == "own") { foreach (dynamic m in Ask("SELECT * FROM WmiMonitorBrightnessMethods WHERE Active=TRUE")) m.WmiSetBrightness(0, level); return false; }
            var mon = Monitors().ElementAtOrDefault(int.Parse(id[1..])); if (mon == 0) return false; var heard = false;
            Ask(mon, (h, least, was, most) =>
            {
                var to = least + (uint)Math.Round((most - least) * level / 100.0); if (to == was) { heard = true; return; } if (!SetMonitorBrightness(h, to)) return; if (Listens.Contains(id)) { heard = true; return; }
                for (var i = 0; i < 10 && !heard; i++) { Thread.Sleep(120); heard = GetMonitorBrightness(h, out _, out var now, out _) && now != was; } if (heard) Listens.Add(id);
            });
            if (heard) return false; Shades[id] = level; return true;
        }
#endif
    }
    static readonly HashSet<string> Listens = new();

    public static Box? Place(string id) { var m = Monitors().ElementAtOrDefault(int.Parse(id[1..])); if (m == 0) return null; var i = new Info { Size = Marshal.SizeOf<Info>() }; return GetMonitorInfoW(m, ref i) ? i.All : null; }

    static List<IntPtr> Monitors() { var all = new List<IntPtr>(); EnumDisplayMonitors(0, 0, (m, _, _, _) => { all.Add(m); return true; }, 0); return all; }
    static void Ask(IntPtr m, Action<IntPtr, uint, uint, uint> use)
    {
        if (!GetNumberOfPhysicalMonitorsFromHMONITOR(m, out var n) || n == 0) return; var real = new Real[n]; if (!GetPhysicalMonitorsFromHMONITOR(m, n, real)) return; var done = false;
        foreach (var r in real) { try { for (var i = 0; i < 3 && !done; i++) { if (i > 0) Thread.Sleep(60); if (GetMonitorBrightness(r.Handle, out var least, out var now, out var most) && most > least) { done = true; use(r.Handle, least, Math.Clamp(now, least, most), most); } } } finally { DestroyPhysicalMonitor(r.Handle); } }
    }

    static dynamic Wmi() { dynamic l = Activator.CreateInstance(Type.GetTypeFromProgID("WbemScripting.SWbemLocator")!)!; return l.ConnectServer(".", "root\\wmi"); }
    static dynamic Ask(string what) => Wmi().ExecQuery(what);
    static int? Own() { try { foreach (dynamic m in Ask("SELECT * FROM WmiMonitorBrightness WHERE Active=TRUE")) return (int)m.CurrentBrightness; } catch (Exception ex) when (ex is COMException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException or UnauthorizedAccessException) { Debug.WriteLine(ex); } return null; }

    /// <summary>Tells when a laptop's brightness keys were used. Does nothing on a PC without its own screen.</summary>
    public static void Watch(Action<int> changed)
    {
        var t = new Thread(() =>
        {
            if (Own() == null) return;
            try { dynamic events = Wmi().ExecNotificationQuery("SELECT * FROM WmiMonitorBrightnessEvent"); while (true) { dynamic e = events.NextEvent(-1); changed((int)e.Brightness); } }
            catch (Exception ex) when (ex is COMException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException or UnauthorizedAccessException) { Debug.WriteLine(ex); }
        }) { IsBackground = true, Name = "Brightness keys" }; t.Start();
    }

    // ---------- night light ----------
    // Windows keeps it as a small block of bytes and has no official way to switch it, so anything that doesn't look exactly as expected is left alone
    const string Where = @"Software\Microsoft\Windows\CurrentVersion\CloudStore\Store\DefaultAccount\Current\default$windows.data.bluelightreduction.bluelightreductionstate\windows.data.bluelightreduction.bluelightreductionstate";
    static readonly byte[] Start = { 0x43, 0x42, 1, 0, 0x0A, 2, 1, 0, 0x2A, 6 }, Inner = { 0x43, 0x42, 1, 0 }, OnMark = { 0x10, 0 };

    static (int Size, int Body)? Parts(byte[] b)
    {
        if (!b.AsSpan().StartsWith(Start)) return null; var i = Start.Length; while (i < b.Length && (b[i] & 128) != 0) i++; i++; // the time it last changed
        if (i + 8 > b.Length || b[i] != 0x2A || b[i + 1] != 0x2B || b[i + 2] != 0x0E) return null; var size = i + 3; var body = size + 1 + Inner.Length;
        return b[size] < 128 && size + 1 + b[size] <= b.Length && b.AsSpan(size + 1).StartsWith(Inner) ? (size, body) : null;
    }
    static bool Marked(byte[] b, int body) => b.AsSpan(body).StartsWith(OnMark);

    /// <summary>Null when Windows hasn't set it up yet, or keeps it in a way Winii doesn't know.</summary>
    public static bool? Night()
    {
#if DEBUG
        if (Fake is { } f) return f["night"]?.GetValue<bool>();
#endif
        using var k = Registry.CurrentUser.OpenSubKey(Where); return k?.GetValue("Data") is byte[] b && Parts(b) is { } p ? Marked(b, p.Body) : null;
    }

    public static bool SetNight(bool on)
    {
#if DEBUG
        if (Fake is { } f) { if (f["night"] == null) return false; f["night"] = on; Keep(f); } return true;
#else
        using var k = Registry.CurrentUser.OpenSubKey(Where, true); if (k?.GetValue("Data") is not byte[] b || Changed(b, on, DateTimeOffset.UtcNow.ToUnixTimeSeconds()) is not { } now) return false;
        if (!now.AsSpan().SequenceEqual(b)) k.SetValue("Data", now, RegistryValueKind.Binary); return true;
#endif
    }

    /// <summary>The same block with night light on or off and a new time, or null when it isn't understood.</summary>
    public static byte[]? Changed(byte[] b, bool on, long time)
    {
        if (Parts(b) is not { } p) return null; if (Marked(b, p.Body) == on) return b;
        var o = new List<byte>(Start); for (; time > 127; time >>= 7) o.Add((byte)(time & 127 | 128)); o.Add((byte)time);
        o.AddRange(new byte[] { 0x2A, 0x2B, 0x0E, (byte)(b[p.Size] + (on ? 2 : -2)) }); o.AddRange(Inner); if (on) o.AddRange(OnMark); o.AddRange(b.Skip(p.Body + (on ? 0 : 2))); return o.ToArray();
    }

#if DEBUG
    static string? FakeFile => Environment.GetEnvironmentVariable("WINII_LIGHT");
    static System.Text.Json.Nodes.JsonObject? Fake => FakeFile is { } p && System.IO.File.Exists(p) ? System.Text.Json.Nodes.JsonNode.Parse(System.IO.File.ReadAllText(p)) as System.Text.Json.Nodes.JsonObject : null;
    static void Keep(System.Text.Json.Nodes.JsonObject f) => System.IO.File.WriteAllText(FakeFile!, f.ToJsonString());
#endif
}
