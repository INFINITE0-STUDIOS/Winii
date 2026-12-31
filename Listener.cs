using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Winii;

/// <summary>Hears only what the Spotify app plays (not games, and not Winii) to find its beat. Nothing is recorded or kept.</summary>
public sealed class Listener(Action<double, double> beat)
{
    CancellationTokenSource? _on; volatile bool _newSong;

    public void NewSong() => _newSong = true;
    public void Stop() { _on?.Cancel(); _on = null; }
    public void Start()
    {
        if (_on != null) return; var on = _on = new CancellationTokenSource();
        new Thread(() => { try { Listen(on.Token); } catch (Exception ex) when (ex is COMException or InvalidCastException or EntryPointNotFoundException or DllNotFoundException or InvalidOperationException or System.ComponentModel.Win32Exception) { Debug.WriteLine(ex); } }) { IsBackground = true, Name = "Beat", Priority = ThreadPriority.BelowNormal }.Start();
    }

    /// <summary>The first of the Spotify app's processes. Sound comes from one of the ones it started, and those are included.</summary>
    static int App()
    {
        var name = "Spotify";
#if DEBUG
        name = Environment.GetEnvironmentVariable("WINII_MEDIA") ?? name;
#endif
        return Process.GetProcessesByName(name).OrderBy(p => { try { return p.StartTime; } catch (System.ComponentModel.Win32Exception) { return DateTime.MaxValue; } }).FirstOrDefault()?.Id ?? 0;
    }

    void Listen(CancellationToken stop)
    {
        var id = App(); if (id == 0) return;
        var ask = Marshal.AllocHGlobal(12); var how = Marshal.AllocHGlobal(24); var format = Marshal.AllocHGlobal(18);
        try
        {
            Marshal.WriteInt32(ask, 0, 1); Marshal.WriteInt32(ask, 4, id); Marshal.WriteInt32(ask, 8, 0); // one program and everything it started
            for (var i = 0; i < 24; i += 4) Marshal.WriteInt32(how, i, 0); Marshal.WriteInt16(how, 0, 65); Marshal.WriteInt32(how, 8, 12); Marshal.WriteIntPtr(how, 16, ask); // a "blob" holding the lines above
            var done = new Done(); var kind = typeof(IAudioClient).GUID;
            ActivateAudioInterfaceAsync(@"VAD\Process_Loopback", ref kind, how, done, out _); if (!done.Ready.Wait(4000)) return;
            done.Operation!.GetActivateResult(out var hr, out var found); Marshal.ThrowExceptionForHR(hr); var client = (IAudioClient)found;
            // 44,100 stereo decimals; Windows converts to that
            Marshal.WriteInt16(format, 0, 3); Marshal.WriteInt16(format, 2, 2); Marshal.WriteInt32(format, 4, 44100); Marshal.WriteInt32(format, 8, 44100 * 8); Marshal.WriteInt16(format, 12, 8); Marshal.WriteInt16(format, 14, 32); Marshal.WriteInt16(format, 16, 0);
            Marshal.ThrowExceptionForHR(client.Initialize(0, 0x80020000, 2_000_000, 0, format, IntPtr.Zero));
            var service = typeof(IAudioCaptureClient).GUID; Marshal.ThrowExceptionForHR(client.GetService(ref service, out var got)); var capture = (IAudioCaptureClient)got;
            Marshal.ThrowExceptionForHR(client.Start()); var finder = new BeatFinder(); var mono = new float[8192]; var both = new float[16384]; var heard = Stopwatch.StartNew();
            try
            {
                while (!stop.IsCancellationRequested)
                {
                    Thread.Sleep(10); if (_newSong) { _newSong = false; finder.Reset(); }
                    while (capture.GetNextPacketSize(out var waiting) == 0 && waiting > 0)
                    {
                        if (capture.GetBuffer(out var data, out var frames, out var flags, out _, out _) != 0) break; var n = Math.Min((int)frames, mono.Length);
                        if ((flags & 2) != 0) Array.Clear(mono, 0, n); else { Marshal.Copy(data, both, 0, n * 2); for (var i = 0; i < n; i++) mono[i] = (both[2 * i] + both[2 * i + 1]) * .5f; }
                        capture.ReleaseBuffer(frames); heard.Restart(); if (finder.Add(mono.AsSpan(0, n)) && finder.Bpm is { } bpm) beat(bpm, finder.Ago);
                    }
                    if (heard.ElapsedMilliseconds > 3000 && Process.GetProcesses().All(p => p.Id != id)) return; // the app closed
                }
            }
            finally { client.Stop(); }
        }
        finally { Marshal.FreeHGlobal(ask); Marshal.FreeHGlobal(how); Marshal.FreeHGlobal(format); }
    }

    [DllImport("mmdevapi.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void ActivateAudioInterfaceAsync(string device, ref Guid kind, IntPtr how, IActivateDone done, out IActivateOperation operation);

    sealed class Done : IActivateDone, IAgile { public readonly ManualResetEventSlim Ready = new(); public IActivateOperation? Operation; public void ActivateCompleted(IActivateOperation o) { Operation = o; Ready.Set(); } }

    [ComImport, Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAgile { }
    [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IActivateDone { void ActivateCompleted(IActivateOperation operation); }
    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IActivateOperation { void GetActivateResult(out int result, [MarshalAs(UnmanagedType.IUnknown)] out object found); }
    [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        [PreserveSig] int Initialize(int share, uint flags, long buffer, long period, IntPtr format, IntPtr session);
        [PreserveSig] int GetBufferSize(out uint n); [PreserveSig] int GetStreamLatency(out long t); [PreserveSig] int GetCurrentPadding(out uint n); [PreserveSig] int IsFormatSupported(int share, IntPtr format, out IntPtr near); [PreserveSig] int GetMixFormat(out IntPtr format); [PreserveSig] int GetDevicePeriod(out long a, out long b);
        [PreserveSig] int Start(); [PreserveSig] int Stop(); [PreserveSig] int Reset(); [PreserveSig] int SetEventHandle(IntPtr e); [PreserveSig] int GetService(ref Guid kind, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }
    [ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient { [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong place, out ulong time); [PreserveSig] int ReleaseBuffer(uint frames); [PreserveSig] int GetNextPacketSize(out uint frames); }
}
