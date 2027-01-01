using System.Runtime.InteropServices;

namespace Winii;

/// <summary>Speakers and microphones, and which ones Windows uses.</summary>
public static class AudioDevices
{
    public record Device(string Id, string Name, bool On);

    public static (List<Device> Speakers, List<Device> Mics) All() { var e = (IEnumerator)new Enumerator(); return (List(e, 0), List(e, 1)); }

    static List<Device> List(IEnumerator e, int flow)
    {
        var all = new List<Device>(); string? main = null; if (e.GetDefaultAudioEndpoint(flow, 0, out var d) == 0 && d != null) d.GetId(out main); if (e.EnumAudioEndpoints(flow, 1, out var list) != 0) return all; list.GetCount(out var n);
        for (var i = 0; i < n; i++)
        {
            if (list.Item(i, out var one) != 0) continue; one.GetId(out var id); if (one.OpenPropertyStore(0, out var props) != 0) continue;
            var key = new Key { Set = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), Id = 14 }; props.GetValue(ref key, out var v); var name = v.Type == 31 ? Marshal.PtrToStringUni(v.Text) : null; PropVariantClear(ref v); all.Add(new(id, name ?? "Unknown device", id == main));
        }
        return all.OrderByDescending(x => x.On).ThenBy(x => x.Name).ToList();
    }

    /// <summary>Makes it the default. If the user has calls on a different device, that stays as it is.</summary>
    public static void Use(string id)
    {
        var e = (IEnumerator)new Enumerator(); var flow = List(e, 0).Any(d => d.Id == id) ? 0 : 1; string? Now(int role) { string? x = null; if (e.GetDefaultAudioEndpoint(flow, role, out var d) == 0 && d != null) d.GetId(out x); return x; }
        var c = (IPolicyConfig)new PolicyConfig(); foreach (var role in Now(2) == Now(0) ? new[] { 0, 1, 2 } : new[] { 0, 1 }) Marshal.ThrowExceptionForHR(c.SetDefaultEndpoint(id, role));
    }

    static IVolume? Speaker()
    {
        try { var e = (IEnumerator)new Enumerator(); var id = typeof(IVolume).GUID; return e.GetDefaultAudioEndpoint(0, 1, out var d) == 0 && d != null && d.Activate(ref id, 23, IntPtr.Zero, out var p) == 0 ? (IVolume)Take(p) : null; }
        catch (Exception ex) when (ex is COMException or InvalidCastException) { return null; }
    }
    /// <summary>The speakers or microphone in use, ready to listen to, and which one it is.</summary>
    public static (IntPtr Client, string Id)? Open(int flow) { var e = (IEnumerator)new Enumerator(); var kind = new Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"); if (e.GetDefaultAudioEndpoint(flow, 0, out var d) != 0 || d == null) return null; d.GetId(out var id); return d.Activate(ref kind, 23, IntPtr.Zero, out var p) == 0 ? (p, id) : null; }
    public static string? InUse(int flow) { var e = (IEnumerator)new Enumerator(); if (e.GetDefaultAudioEndpoint(flow, 0, out var d) != 0 || d == null) return null; d.GetId(out var id); return id; }
    static object Take(IntPtr p) { try { return Marshal.GetObjectForIUnknown(p); } finally { Marshal.Release(p); } }
    /// <summary>The PC's volume from 0 to 1, or null when there's nothing to play sound on.</summary>
    public static double? Volume() => Speaker() is { } v && v.GetMasterVolumeLevelScalar(out var level) == 0 ? v.GetMute(out var off) == 0 && off ? 0 : level : null;
    public static void SetVolume(double level) { if (Speaker() is not { } v) return; var who = Guid.Empty; v.SetMasterVolumeLevelScalar((float)level, ref who); v.SetMute(level <= 0, ref who); }
    /// <summary>One press of a volume key: 1 up, -1 down, 0 mute. Gives what it is now, or null when there's nothing to play sound on.</summary>
    public static (double Level, bool Off)? Press(int way)
    {
        if (Speaker() is not { } v || v.GetMasterVolumeLevelScalar(out var level) != 0) return null; v.GetMute(out var off); var who = Guid.Empty; double now = level;
        if (way == 0) { off = !off; v.SetMute(off, ref who); } else { now = Math.Clamp(Math.Round(level * 100) + way * 2, 0, 100) / 100; v.SetMasterVolumeLevelScalar((float)now, ref who); off = false; v.SetMute(off, ref who); }
        return (now, off);
    }
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IVolume { [PreserveSig] int A(IntPtr p); [PreserveSig] int B(IntPtr p); [PreserveSig] int C(out int n); [PreserveSig] int D(float v, ref Guid g); [PreserveSig] int SetMasterVolumeLevelScalar(float v, ref Guid g); [PreserveSig] int E(out float v); [PreserveSig] int GetMasterVolumeLevelScalar(out float v); [PreserveSig] int F(uint c, float v, ref Guid g); [PreserveSig] int G(uint c, float v, ref Guid g); [PreserveSig] int H(uint c, out float v); [PreserveSig] int I(uint c, out float v); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool on, ref Guid g); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool on); }

    [DllImport("ole32.dll")] static extern int PropVariantClear(ref Variant v);
    [StructLayout(LayoutKind.Sequential)] struct Key { public Guid Set; public int Id; }
    [StructLayout(LayoutKind.Sequential)] struct Variant { public ushort Type; ushort a, b, c; public IntPtr Text; IntPtr d; }
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator { }
    [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class PolicyConfig { }
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int state, out ICollection list); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice? d); }
    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ICollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IDevice d); }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDevice { [PreserveSig] int Activate(ref Guid id, int how, IntPtr p, out IntPtr o); [PreserveSig] int OpenPropertyStore(int how, out IStore s); [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id); }
    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IStore { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetAt(int i, out Key k); [PreserveSig] int GetValue(ref Key k, out Variant v); }
    [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig { void A(); void B(); void C(); void D(); void E(); void F(); void G(); void H(); void I(); void J(); [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role); }
}
