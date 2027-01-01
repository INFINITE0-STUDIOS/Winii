using System.Runtime.InteropServices;

namespace Winii;

public record Display(string Id, string Name, int X, int Y, int W, int H, bool Main, bool On, string? Copies);

/// <summary>The displays plugged in, how they're laid out, and switching between extended and mirrored.</summary>
public static class Displays
{
    [StructLayout(LayoutKind.Sequential)] struct Luid { public uint Low; public int High; }
    [StructLayout(LayoutKind.Sequential)] struct PathInfo { public Luid SA; public uint SourceId, SourceMode, SourceStatus; public Luid TA; public uint TargetId, TargetMode, Tech, Rotation, Scaling, RateN, RateD, Scan; public int Available; public uint TargetStatus, Flags; }
    [StructLayout(LayoutKind.Sequential, Size = 64)] struct ModeInfo { public uint Type, Id; public Luid Adapter; public uint W, H, Format; public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct Head { public uint Type; public int Size; public Luid Adapter; public uint Id; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct TargetName { public Head Head; public uint Flags, Tech; public ushort Maker, Product; public uint Connector; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Path; }
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out int paths, out int modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref int n, [Out] PathInfo[] paths, ref int m, [Out] ModeInfo[] modes, IntPtr topology);
    [DllImport("user32.dll")] static extern int SetDisplayConfig(int n, [In] PathInfo[]? paths, int m, [In] ModeInfo[]? modes, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int DisplayConfigGetDeviceInfo(ref TargetName name);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SourceName { public Head Head; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name; }
    [StructLayout(LayoutKind.Sequential)] struct WhiteLevel { public Head Head; public uint Level; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int DisplayConfigGetDeviceInfo(ref SourceName name);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref WhiteLevel level);

    /// <summary>How bright plain white is on an HDR display, where 1 is the standard 80 nits.</summary>
    public static double White(string display)
    {
        foreach (var p in Ask(2).Paths)
        {
            var s = new SourceName { Head = new Head { Type = 1, Size = Marshal.SizeOf<SourceName>(), Adapter = p.SA, Id = p.SourceId } }; if (DisplayConfigGetDeviceInfo(ref s) != 0 || s.Name != display) continue;
            var w = new WhiteLevel { Head = new Head { Type = 11, Size = Marshal.SizeOf<WhiteLevel>(), Adapter = p.TA, Id = p.TargetId } }; if (DisplayConfigGetDeviceInfo(ref w) == 0 && w.Level > 0) return w.Level / 1000.0;
        }
        return 1;
    }

    static (PathInfo[] Paths, ModeInfo[] Modes) Ask(uint which)
    {
        for (var tries = 0; tries < 4; tries++)
        {
            if (GetDisplayConfigBufferSizes(which, out var n, out var m) != 0) break; var p = new PathInfo[n]; var q = new ModeInfo[m]; var r = QueryDisplayConfig(which, ref n, p, ref m, q, IntPtr.Zero); if (r == 122) continue; // it changed while asking
            if (r != 0) break; return (p[..n], q[..m]);
        }
        return (Array.Empty<PathInfo>(), Array.Empty<ModeInfo>());
    }

    static (string Id, string Name) Named(PathInfo p)
    {
        var t = new TargetName { Head = new Head { Type = 2, Size = Marshal.SizeOf<TargetName>(), Adapter = p.TA, Id = p.TargetId } }; if (DisplayConfigGetDeviceInfo(ref t) != 0) return ("", "Display");
        return (t.Path, t.Name is { Length: > 0 } n ? n : t.Tech is 0x80000000 or 11 or 13 ? "Built-in display" : "Display");
    }

    public static List<Display> All()
    {
        var (on, modes) = Ask(2); var list = new List<Display>(); var sources = new Dictionary<(uint, int, uint), string>();
        foreach (var p in on)
        {
            var (id, name) = Named(p); if (id == "") id = $"{p.TA.Low}-{p.TargetId}"; var key = (p.SA.Low, p.SA.High, p.SourceId); var copies = sources.TryGetValue(key, out var first) ? first : null; sources.TryAdd(key, id);
            if (p.SourceMode >= modes.Length) continue; var s = modes[p.SourceMode]; list.Add(new(id, name, s.X, s.Y, (int)s.W, (int)s.H, s.X == 0 && s.Y == 0 && copies == null, true, copies));
        }
        // Plugged in, but turned off in Windows
        foreach (var p in Ask(1).Paths.Where(p => p.Available != 0)) { var (id, name) = Named(p); if (id != "" && list.All(d => d.Id != id)) list.Add(new(id, name, 0, 0, 0, 0, false, false, null)); }
        return list;
    }

    static (PathInfo[], ModeInfo[])? _before;
    /// <summary>Extends or mirrors the displays, remembering how they were so it can be undone.</summary>
    public static bool Set(bool mirror) { _before = Ask(2); return SetDisplayConfig(0, null, 0, null, 0x80 | (mirror ? 2u : 4u)) == 0; }
    public static void Undo() { if (_before is not { } b) return; _before = null; SetDisplayConfig(b.Item1.Length, b.Item1, b.Item2.Length, b.Item2, 0x80 | 0x20 | 0x400 | 0x200); }
    public static void Keep() => _before = null;
}
