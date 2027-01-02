using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.IO;
using System.Runtime.InteropServices;
using LibVLCSharp.Shared;
using Microsoft.Web.WebView2.Core;
using Film = LibVLCSharp.Shared.Media;

namespace Winii;

/// <summary>Plays one video with VLC's engine. VLC draws each picture into memory it shares with the page, and the page shows it, so Winii's own buttons and captions can sit on top.</summary>
public sealed class Vlc
{
    // What the start of the shared memory says. ui/video.js reads the same list
    const int Count = 0, Newest = 1, Reading = 2, Wide = 3, High = 4, Row = 5, State = 6, Time = 7, Length = 8, ShownW = 9, ShownH = 10, Matrix = 11, Light = 12, Each = 13, Tall = 14, SkipX = 15, SkipY = 16, Head = 64, Slots = 3;
    const int Opening = 0, Playing = 1, Paused = 2, Ended = 3, Failed = 4;

    static LibVLC? _lib; static readonly object Once = new();
    /// <summary>VLC's engine, started the first time it's needed.</summary>
    static LibVLC Lib
    {
        get
        {
            lock (Once)
            {
                if (_lib != null) return _lib; Core.Initialize(Path.Combine(AppContext.BaseDirectory, "libvlc", "win-x64"));
                var how = new List<string> { "--no-lua", "--no-stats", "--no-osd", "--no-snapshot-preview", "--no-video-title-show", "--no-metadata-network-access", "--no-sub-autodetect-file" };
#if DEBUG
                if (Environment.GetEnvironmentVariable("WINII_ASIDE") != null) how.Add("--aout=adummy"); // tests stay silent
#endif
                return _lib = new LibVLC(how.ToArray());
            }
        }
    }

    /// <summary>Starting VLC takes a moment, so it's done while the gallery opens.</summary>
    public static void Warm() => Task.Run(() => { try { _ = Lib; } catch (Exception ex) { App.Note(ex); } });

    readonly BlockingCollection<Action> _todo = new(); readonly MediaPlayer _player; readonly Film _media; readonly CoreWebView2SharedBuffer _shared; unsafe readonly int* _head; unsafe readonly byte* _pictures;
    readonly int _most; (int W, int H) _size; readonly bool _sure; long _seek = -1; int _own = -1, _loud = 100; bool _muted; volatile bool _wants = true;

    /// <summary>VLC may still be reading about a video that took too long, so it's told to stop first.</summary>
    public static void Drop(Film m) { m.ParseStop(); m.Dispose(); }

    /// <summary>What a video is, found before it's played.</summary>
    public sealed record About(Film Media, int W, int H, double Shape, int Matrix, int Light, VideoOrientation Way);
    public static async Task<About> Look(string file)
    {
        var m = await Task.Run(() => new Film(Lib, file, FromType.FromPath));
        try
        {
            await m.Parse(MediaParseOptions.ParseLocal, 6000); m.ParseStop(); int w, h; double shape; VideoOrientation way;
            (w, h, shape, way) = Size(m); var (matrix, light) = await Task.Run(() => Colors(file)); if (matrix == 0) matrix = Math.Min(w, h) >= 720 || w == 0 ? 1 : 2; return new(m, w, h, shape, matrix, light, way);
        }
        catch { Drop(m); throw; }
    }
    static (int W, int H, double Shape, VideoOrientation Way) Size(Film m)
    {
        foreach (var t in m.Tracks) if (t.TrackType == TrackType.Video && t.Data.Video is { Width: > 0, Height: > 0 } v)
            {
                int w = (int)v.Width, h = (int)v.Height; var shape = (double)w * (v.SarNum > 0 && v.SarDen > 0 ? (double)v.SarNum / v.SarDen : 1) / h;
                return v.Orientation is VideoOrientation.LeftTop or VideoOrientation.LeftBottom or VideoOrientation.RightTop or VideoOrientation.RightBottom ? (h, w, 1 / shape, v.Orientation) : (w, h, shape, v.Orientation); // filmed with the phone turned
            }
        return (0, 0, 0, VideoOrientation.TopLeft);
    }
    static (int W, int H) Fit(int w, int h, double wide, double high) { var less = Math.Min(1, Math.Min(wide / w, high / h)); return (Math.Max(2, (int)(w * less) & ~1), Math.Max(2, (int)(h * less) & ~1)); }
    /// <summary>How a video keeps its colors: 1 is HD, 2 is older video, 3 is wide color. Light is 1 or 2 for the two kinds of HDR.</summary>
    static (int, int) Colors(string file)
    {
        try
        {
            using var f = File.OpenRead(file); var b = new byte[16]; long at = 0, size = Math.Min(f.Length, 1 << 20); int matrix = 0, light = 0;
            (int, int) Say() => (matrix switch { 1 => 1, 5 or 6 => 2, 9 or 10 => 3, _ => 0 }, light switch { 16 => 1, 18 => 2, _ => 0 });
            f.ReadAtLeast(b, 16, false); var web = b[0] == 0x1A && b[1] == 0x45; if (!web) // MP4 and MOV are boxes in a row, and the one called moov describes the video
            {
                for (size = 0; at + 16 <= f.Length; at += size)
                {
                    f.Position = at; f.ReadExactly(b); size = BinaryPrimitives.ReadUInt32BigEndian(b); if (size == 1) size = (long)BinaryPrimitives.ReadUInt64BigEndian(b.AsSpan(8)); if (size < 8) return (0, 0); if (b.AsSpan(4, 4).SequenceEqual("moov"u8)) break;
                }
                if (at + 16 > f.Length) return (0, 0);
            }
            f.Position = at; var all = new byte[(int)Math.Min(Math.Min(size, 32 << 20), f.Length - at)]; f.ReadExactly(all); ReadOnlySpan<byte> s = all;
            if (web) { if (s.IndexOf((ReadOnlySpan<byte>)[0x55, 0xB1, 0x81]) is >= 0 and var m && m + 3 < s.Length) matrix = s[m + 3]; if (s.IndexOf((ReadOnlySpan<byte>)[0x55, 0xBA, 0x81]) is >= 0 and var t && t + 3 < s.Length) light = s[t + 3]; return Say(); }
            var c = s.IndexOf("colrnclx"u8); if (c < 0) c = s.IndexOf("colrnclc"u8); if (c < 0 || c + 14 > s.Length) return (0, 0); light = s[c + 11]; matrix = s[c + 13]; return Say();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return (0, 0); }
    }

    /// <summary>Needs the window's own thread, because the page's shared memory is made there.</summary>
    public unsafe Vlc(About a, CoreWebView2 page, CoreWebView2Environment env, string id)
    {
        // Bigger than 4K is shown at 4K
        _sure = a.W > 0; int w = _sure ? a.W : 1920, h = _sure ? a.H : 1080; _size = w > h ? Fit(w, h, 3840, 2400) : Fit(w, h, 2400, 3840);
        var row = (_size.W + 127) & ~63; _most = row * (_size.H + 64) * 3 / 2; _media = a.Media;
        _shared = env.CreateSharedBuffer((ulong)(Head * 4 + 64 + _most * Slots)); _head = (int*)_shared.Buffer; _pictures = (byte*)_shared.Buffer + Head * 4; new Span<int>(_head, Head).Clear();
        _head[Newest] = _head[Reading] = -1; _head[Wide] = _size.W; _head[High] = _head[Tall] = _size.H; _head[Row] = row; var shape = a.Shape > 0 ? a.Shape : (double)w / h; (_head[ShownW], _head[ShownH]) = ((int)Math.Round(shape * 10000), 10000); _head[Matrix] = a.Matrix; _head[Each] = _most; _head[Light] = a.Light;
        page.PostSharedBufferToScript(_shared, CoreWebView2SharedBufferAccess.ReadWrite, $$"""{"id":"{{id}}"}""");
        _player = new MediaPlayer(_media) { EnableHardwareDecoding = true, EnableKeyInput = false, EnableMouseInput = false };
        _player.SetVideoFormatCallbacks((ref IntPtr _, IntPtr kind, ref uint w, ref uint h, ref uint rows, ref uint lines) =>
        {
            if (!_sure) // some kinds only say how big they are once they play
            {
                _size = Fit((int)w, (int)h, 1920, 1080); row = (_size.W + 63) & ~63; (_head[Wide], _head[High], _head[Tall], _head[Row], _head[ShownW]) = (_size.W, _size.H, _size.H, row, (int)((double)w / h * 10000)); Do(() => { if (Size(_media).Shape is > 0 and var real) _head[ShownW] = (int)Math.Round(real * 10000); });
            }
            // VLC often keeps a few more lines than there are to see. Taking them too is far quicker than having it trim every picture
            int moreW = (int)w - _size.W, moreH = (int)h - _size.H; var (tw, th) = _size; if (_sure && moreW is >= 0 and <= 64 && moreH is >= 0 and <= 64 && moreW % 2 == 0 && moreH % 2 == 0)
            {
                (tw, th) = ((int)w, (int)h); _head[SkipX] = a.Way is VideoOrientation.RightTop or VideoOrientation.RightBottom or VideoOrientation.TopRight or VideoOrientation.BottomRight ? moreW : 0; _head[SkipY] = a.Way is VideoOrientation.BottomLeft or VideoOrientation.BottomRight or VideoOrientation.LeftBottom or VideoOrientation.RightBottom ? moreH : 0;
            }
            _head[Tall] = th; "I420"u8.CopyTo(new Span<byte>((void*)kind, 4)); (w, h) = ((uint)tw, (uint)th); fixed (uint* r = &rows, l = &lines) { r[0] = (uint)row; r[1] = r[2] = (uint)row / 2; l[0] = (uint)th; l[1] = l[2] = (uint)th / 2; } return 1;
        }, null);
        _player.SetVideoCallbacks((_, planes) =>
        {
            var to = 0; while (to == _head[Newest] || to == Volatile.Read(ref _head[Reading])) to++; // never the one that's showing
            var p = _pictures + (long)to * _most; var l = (IntPtr*)planes; l[0] = (IntPtr)p; var tall = _head[Tall]; l[1] = (IntPtr)(p + row * tall); l[2] = (IntPtr)(p + row * tall + row / 2 * (tall / 2)); return to;
        }, null, (_, now) => { Volatile.Write(ref _head[Newest], (int)now); Interlocked.Increment(ref _head[Count]); });
        void Is(int s) => Volatile.Write(ref _head[State], s);
        _player.Playing += (_, _) => { Is(Playing); if (_own < 0) Do(() => { _own = Math.Max(0, _player.Volume); Loud(); }); }; _player.Paused += (_, _) => Is(Paused); _player.EndReached += (_, _) => { _head[Time] = _head[Length]; _wants = false; Is(Ended); }; _player.EncounteredError += (_, _) => Is(Failed);
        _player.TimeChanged += (_, e) => _head[Time] = (int)Math.Min(int.MaxValue, e.Time); _player.LengthChanged += (_, e) => _head[Length] = (int)Math.Min(int.MaxValue, e.Length); _head[Length] = (int)Math.Clamp(_media.Duration, 0, int.MaxValue);
        // VLC can wait on itself when it's told things from the wrong place, so everything goes through one line of its own
        new Thread(() => { foreach (var go in _todo.GetConsumingEnumerable()) try { go(); } catch (Exception ex) { App.Note(ex); } }) { IsBackground = true, Name = "VLC" }.Start(); Do(() => { if (!_player.Play()) Is(Failed); });
    }
    void Do(Action go) { try { _todo.Add(go); } catch (InvalidOperationException) { } } // it's closing

    public unsafe void Play() { _wants = true; Do(() => { if (!_wants) return; if (_head[State] == Ended) Again(0); else if (_player.State == VLCState.Paused) _player.SetPause(false); }); }
    public unsafe void Pause() { _wants = false; Do(() => { if (!_wants && _head[State] == Playing) _player.SetPause(true); }); }
    public unsafe void Seek(double seconds)
    {
        Interlocked.Exchange(ref _seek, (long)(Math.Max(0, seconds) * 1000));
        Do(() => { var to = Interlocked.Exchange(ref _seek, -1); if (to < 0) return; if (_head[State] == Ended) Again(to); else { _player.Time = to; if (_head[State] == Paused) _head[Time] = (int)to; } }); // while dragging, only the newest place matters
    }
    /// <summary>VLC lets go of a video at its end, so it has to be opened again.</summary>
    unsafe void Again(long to)
    {
        _player.Stop(); _head[State] = Opening; _head[Time] = (int)to; if (!_player.Play()) { _head[State] = Failed; return; } for (var i = 0; i < 300 && _head[State] == Opening; i++) Thread.Sleep(10);
        if (to > 0) _player.Time = to; if (!_wants) { Thread.Sleep(60); _player.SetPause(true); }
    }
    public void Volume(int loud, bool muted) { (_loud, _muted) = (Math.Clamp(loud, 0, 100), muted); Do(Loud); }
    void Loud() { if (_own >= 0) _player.Volume = _muted ? 0 : (int)Math.Round(_own * _loud / 100.0); }
    public void Rate(float speed) => Do(() => _player.SetRate(Math.Clamp(speed, .25f, 2)));

    /// <summary>Stops, and gives everything back once VLC has really finished with it.</summary>
    public void Close(Action<Action> onWindow)
    {
        Do(() => { if (_own >= 0 && (_muted || _loud < 100)) _player.Volume = _own; _player.Stop(); _player.Dispose(); _media.Dispose(); onWindow(_shared.Dispose); }); _todo.CompleteAdding(); // Windows would remember the volume for next time
    }

    /// <summary>One picture from a video, as 4 bytes a dot, for kinds of video Windows can't open.</summary>
    public static unsafe (byte[] Dots, int W, int H)? Still(string file, int most)
    {
        var a = Task.Run(() => Look(file)).GetAwaiter().GetResult(); int w = 0, h = 0, row = 0; if (a.W > 0) (w, h) = Fit(Math.Max(2, (int)Math.Round(a.H * a.Shape)), a.H, most, most); var at = Marshal.AllocHGlobal((most * 4 + 64) * most + 64); var first = (IntPtr)(((long)at + 63) & ~63L); using var seen = new ManualResetEventSlim();
        a.Media.AddOption(":no-audio"); if (a.Media.Duration > 3000) a.Media.AddOption(":start-time=1"); var p = new MediaPlayer(a.Media);
        try
        {
            p.SetVideoFormatCallbacks((ref IntPtr _, IntPtr kind, ref uint x, ref uint y, ref uint rows, ref uint lines) => { if (w == 0) (w, h) = Fit((int)x, (int)y, most, most); row = (w * 4 + 63) & ~63; "RV32"u8.CopyTo(new Span<byte>((void*)kind, 4)); (x, y, rows, lines) = ((uint)w, (uint)h, (uint)row, (uint)h); return 1; }, null);
            p.SetVideoCallbacks((_, planes) => { *(IntPtr*)planes = first; return 0; }, null, (_, _) => seen.Set()); p.Play(); if (!seen.Wait(8000)) return null; p.Stop();
            var dots = new byte[w * 4 * h]; for (var y = 0; y < h; y++) Marshal.Copy(first + y * row, dots, y * w * 4, w * 4); return (dots, w, h);
        }
        finally { p.Stop(); p.Dispose(); Drop(a.Media); Marshal.FreeHGlobal(at); }
    }
}
