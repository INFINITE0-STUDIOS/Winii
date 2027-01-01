using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

namespace Winii;

/// <summary>Keeps the last 30 seconds of the game in front, in memory only, so a clip of them can be saved. Nothing is written until the user asks, and whatever isn't the game is left out.</summary>
public sealed unsafe class Clips
{
    const long Second = 10_000_000, Frame = Second / 60, Keep = 30 * Second; const int Rate = 48000;
    record struct Shot(long At, bool Key, byte[] Data); record struct Sound(long At, short[] Data);

    readonly object _lock = new(); readonly LinkedList<Shot> _shots = new(); readonly LinkedList<Sound> _pc = new(), _mic = new();
    readonly bool _useMic; readonly CancellationTokenSource _stop = new();
    IntPtr _window; volatile bool _live; long _offset, _reached; int _w, _h; byte[]? _header;
    /// <summary>Why nothing can be recorded, when that's so.</summary>
    public string? Trouble { get; private set; }

    public Clips(bool mic)
    {
        _useMic = mic; MFStartup(0x20070, 0);
        Go("Clips", Watch); Go("Clip sound", () => Hear(0, _pc)); if (mic) Go("Clip mic", () => Hear(1, _mic));
    }
    static void Go(string name, Action run) => new Thread(() => run()) { IsBackground = true, Name = name, Priority = ThreadPriority.AboveNormal }.Start();
    public void Stop() { _stop.Cancel(); lock (_lock) Forget(); }
    /// <summary>The game's window, or none while something else is in front.</summary>
    public void Follow(IntPtr window) => Volatile.Write(ref _window, window);
    /// <summary>A different game starts with nothing kept.</summary>
    public void Fresh() { lock (_lock) Forget(); }
    void Forget() { _shots.Clear(); _pc.Clear(); _mic.Clear(); }

    static long Now => (long)(Stopwatch.GetTimestamp() * (Second / (double)Stopwatch.Frequency));
    static bool InFront(IntPtr w) =>
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_FRONT") != null ||
#endif
        GetForegroundWindow() == w;

    // ---------- the picture ----------
    void Watch()
    {
        var timer = CreateWaitableTimerExW(0, 0, 2, 0x1F0003); var bad = 0;
        try
        {
            while (!_stop.IsCancellationRequested)
            {
                var w = Volatile.Read(ref _window); if (w == 0 || !InFront(w)) { Thread.Sleep(50); continue; }
                try { using var p = new Pipe(this, MonitorFromWindow(w, 2)); Film(p, timer, ref bad); }
                catch (Exception ex) when (ex is COMException or InvalidOperationException or InvalidCastException or ArgumentException or OutOfMemoryException or UnauthorizedAccessException or NotImplementedException) { Debug.WriteLine(ex); if (++bad >= 8) Trouble = ex.Message; } // a game changing the screen does this too, so it tries again
                finally { Pause(); }
                _stop.Token.WaitHandle.WaitOne(bad > 8 ? 3000 : 250);
            }
        }
        finally { CloseHandle(timer); }
    }

    void Film(Pipe p, IntPtr timer, ref int bad)
    {
        var next = Now; long sent = 0;
        while (!_stop.IsCancellationRequested)
        {
            var w = Volatile.Read(ref _window);
            if (w == 0 || !InFront(w)) { Pause(); Thread.Sleep(20); next = Now; continue; }
            if (MonitorFromWindow(w, 2) != p.Monitor) return;
            next += Frame; var now = Now; if (next < now - Second / 10) next = now; else if (next > now) { var due = now - next; SetWaitableTimer(timer, &due, 0, 0, 0, 0); WaitForSingleObject(timer, 50); }
            var fresh = p.Look(); if (!p.Ready) continue; if (!_live) { Resume(); fresh = true; }
            var at = Now - _offset; if (!fresh && at - sent < Second / 10) continue; // a still picture needs fewer
            p.Send(at, fresh); sent = at; Volatile.Write(ref _reached, at); bad = 0; Trouble = null;
        }
    }
    // Time only passes in the clip while the game is in front
    void Resume() { lock (_lock) { _offset = Now - Volatile.Read(ref _reached) - Frame; _live = true; } }
    void Pause() { lock (_lock) { if (_live) _reached = Math.Max(_reached, Now - _offset); _live = false; } }

    void Got(long at, byte[] data)
    {
        var key = false; byte[]? sps = null, pps = null;
        for (var (i, end) = (Nal(data, 0), 0); i >= 0 && i < data.Length; i = end)
        {
            end = Nal(data, i); var kind = data[i] & 31; if (kind == 5) { key = true; break; } if (kind is 1) break;
            var stop = end < 0 ? data.Length : end - 3; while (stop > i && data[stop - 1] == 0) stop--; if (kind == 7) sps = data[i..stop]; if (kind == 8) pps = data[i..stop]; if (end < 0) break;
        }
        lock (_lock)
        {
            if (_stop.IsCancellationRequested) return; if (sps != null && pps != null) _header = new byte[] { 0, 0, 0, 1 }.Concat(sps).Concat(new byte[] { 0, 0, 0, 1 }).Concat(pps).ToArray();
            if (_shots.Count == 0 && !key) return; _shots.AddLast(new Shot(at, key, data));
            // Lets go of everything before the newest whole picture that's at least 30 seconds old
            var from = at - Keep; LinkedListNode<Shot>? cut = null; for (var n = _shots.First; n != null && n.Value.At <= from; n = n.Next) if (n.Value.Key) cut = n;
            if (cut != null) while (_shots.First != cut) _shots.RemoveFirst();
            var oldest = _shots.First!.Value.At - Second; foreach (var l in new[] { _pc, _mic }) while (l.First is { } f && f.Value.At < oldest) l.RemoveFirst();
        }
    }
    /// <summary>Where the next part of the video data begins, just after its 0 0 1 mark.</summary>
    static int Nal(byte[] d, int from) { for (var i = from; i + 3 < d.Length; i++) if (d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 1) return i + 3; return -1; }

    // ---------- the sound ----------
    void Hear(int flow, LinkedList<Sound> into)
    {
        while (!_stop.IsCancellationRequested)
        {
            try { Listen(flow, into); } catch (Exception ex) when (ex is COMException or InvalidCastException or UnauthorizedAccessException or NotImplementedException) { Debug.WriteLine(ex); } // unplugged, or none at all
            _stop.Token.WaitHandle.WaitOne(1000);
        }
    }
    void Listen(int flow, LinkedList<Sound> into)
    {
        if (AudioDevices.Open(flow) is not { } open) return; var (device, id) = open; IntPtr client = 0, capture = 0; var f = stackalloc ushort[9];
        try
        {
            client = device; *(uint*)f = 1 | 2 << 16; *(uint*)(f + 2) = Rate; *(uint*)(f + 4) = Rate * 4; f[6] = 4; f[7] = 16; f[8] = 0;
            Ok(((delegate* unmanaged<IntPtr, int, uint, long, long, void*, void*, int>)F(client, 3))(client, 0, 0x88000000u | (flow == 0 ? 0x20000u : 0), 2_000_000, 0, f, null)); // Windows changes it to this format
            var kind = new Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"); Ok(((delegate* unmanaged<IntPtr, Guid*, IntPtr*, int>)F(client, 14))(client, &kind, &capture)); Ok(((delegate* unmanaged<IntPtr, int>)F(client, 10))(client)); var looked = Stopwatch.StartNew();
            while (!_stop.IsCancellationRequested)
            {
                Thread.Sleep(15); if (looked.ElapsedMilliseconds > 2000) { looked.Restart(); if (AudioDevices.InUse(flow) != id) return; } // moved to other speakers
                while (true)
                {
                    uint waiting; Ok(((delegate* unmanaged<IntPtr, uint*, int>)F(capture, 5))(capture, &waiting)); if (waiting == 0) break;
                    short* data; uint n, flags; ulong place, time; Ok(((delegate* unmanaged<IntPtr, short**, uint*, uint*, ulong*, ulong*, int>)F(capture, 3))(capture, &data, &n, &flags, &place, &time));
                    var copy = new short[n * 2]; if ((flags & 2) == 0) new ReadOnlySpan<short>(data, copy.Length).CopyTo(copy); ((delegate* unmanaged<IntPtr, uint, int>)F(capture, 4))(capture, n);
                    lock (_lock) if (_live && _shots.Count > 0) into.AddLast(new Sound(((flags & 4) == 0 ? (long)time : Now - n * Second / Rate) - _offset, copy));
                }
            }
        }
        finally { if (capture != 0) ((delegate* unmanaged<IntPtr, int>)F(client, 11))(client); Free(ref capture); Free(ref client); }
    }

    static short[] Mix(long from, long to, IEnumerable<Sound[]> all)
    {
        var mix = new int[(to - from) * Rate / Second * 2];
        foreach (var one in all)
        {
            long next = -1; foreach (var s in one)
            {
                var at = (s.At - from) * Rate / Second; if (next >= 0 && Math.Abs(at - next) < Rate / 25) at = next; next = at + s.Data.Length / 2; // small timing wobbles would click
                for (var i = 0; i < s.Data.Length; i++) { var to2 = at * 2 + i; if (to2 >= 0 && to2 < mix.Length) mix[to2] += s.Data[i]; }
            }
        }
        return Array.ConvertAll(mix, v => (short)Math.Clamp(v, short.MinValue, short.MaxValue));
    }

    // ---------- saving ----------
    /// <summary>Writes the last 30 seconds as a video. False when there's nothing to save yet.</summary>
    public bool Save(string file)
    {
        Shot[] shots; Sound[] pc, mic; byte[]? header; int w, h; lock (_lock) { (shots, pc, mic, header, w, h) = (_shots.ToArray(), _pc.ToArray(), _mic.ToArray(), _header, _w, _h); }
        if (shots.Length < 30 || header == null) return false; long from = shots[0].At, to = shots[^1].At + Frame; IntPtr attrs = 0, writer = 0, video = 0, aac = 0, pcm = 0;
        try
        {
            Ok(MFCreateAttributes(&attrs, 2)); Set(attrs, ContainerType, Mp4); fixed (char* name = file) Ok(MFCreateSinkWriterFromURL(name, 0, attrs, &writer));
            video = Video(H264, w, h); fixed (byte* p = header) { var k = SequenceHeader; Ok(((delegate* unmanaged<IntPtr, Guid*, byte*, uint, int>)F(video, 26))(video, &k, p, (uint)header.Length)); } uint v = Stream(writer, video); Input(writer, v, video, 0);
            aac = Audio(0x1610, 24000); pcm = Audio(1, Rate * 4); uint a = Stream(writer, aac); Input(writer, a, pcm, 0); Ok(((delegate* unmanaged<IntPtr, int>)F(writer, 5))(writer));
            var sound = Mix(from, to, new[] { pc, mic }); var done = 0;
            for (var i = 0; i < shots.Length; i++)
            {
                var s = shots[i]; var end = i + 1 < shots.Length ? shots[i + 1].At : to; fixed (byte* p = s.Data) Write(writer, v, p, s.Data.Length, s.At - from, end - s.At, s.Key);
                var until = i + 1 < shots.Length ? Math.Min(sound.Length, (int)((end - from) * Rate / Second) * 2) : sound.Length; // kept side by side, so the file plays smoothly
                if (until > done && (until - done > Rate / 5 || i + 1 == shots.Length)) { fixed (short* p = sound) Write(writer, a, (byte*)(p + done), (until - done) * 2, done / 2 * Second / Rate, (until - done) / 2 * Second / Rate, true); done = until; }
            }
            Ok(((delegate* unmanaged<IntPtr, int>)F(writer, 11))(writer)); return true;
        }
        finally { Free(ref pcm); Free(ref aac); Free(ref video); Free(ref writer); Free(ref attrs); }
    }
    static void Write(IntPtr writer, uint stream, byte* data, int size, long at, long length, bool key)
    {
        IntPtr buffer = 0, sample = 0; try
        {
            Ok(MFCreateMemoryBuffer((uint)size, &buffer)); byte* to; Ok(((delegate* unmanaged<IntPtr, byte**, void*, void*, int>)F(buffer, 3))(buffer, &to, null, null)); Buffer.MemoryCopy(data, to, size, size); ((delegate* unmanaged<IntPtr, int>)F(buffer, 4))(buffer); ((delegate* unmanaged<IntPtr, uint, int>)F(buffer, 6))(buffer, (uint)size);
            sample = Sample(buffer, at, length); if (key) Set(sample, CleanPoint, 1u); Ok(((delegate* unmanaged<IntPtr, uint, IntPtr, int>)F(writer, 6))(writer, stream, sample));
        }
        finally { Free(ref sample); Free(ref buffer); }
    }

    // ---------- from the screen, through the graphics card, to small video data ----------
    sealed class Pipe : IDisposable
    {
        const int Spares = 12; public readonly IntPtr Monitor; public bool Ready { get; private set; }
        IntPtr _device, _context, _copies, _last, _videoDevice, _videoContext, _maker, _processor, _in, _manager, _sink, _writer, _raw, _rawView, _lastView, _vertex, _pixel; float _wide, _high; readonly IntPtr[] _out = new IntPtr[Spares], _views = new IntPtr[Spares]; int _at = -1;

        public Pipe(Clips clips, IntPtr monitor)
        {
            Monitor = monitor; try { Open(clips); } catch { Dispose(); throw; }
        }

        void Open(Clips clips)
        {
            // The screen has to be read by the graphics card it's plugged into
            IntPtr factory = 0, adapter = 0, output = 0, output1 = 0, many = 0, turn = 0; var id = new Guid("770aae78-f26f-4dba-a829-253c83d1b387"); var desc = stackalloc byte[96]; var rotation = 1;
            try
            {
                Ok(CreateDXGIFactory1(&id, &factory));
                for (uint a = 0; output == 0 && ((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)F(factory, 12))(factory, a, &adapter) >= 0; a++)
                {
                    for (uint o = 0; ((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)F(adapter, 7))(adapter, o, &output) >= 0; o++) { Ok(((delegate* unmanaged<IntPtr, byte*, int>)F(output, 7))(output, desc)); if (*(IntPtr*)(desc + 88) == Monitor) { rotation = *(int*)(desc + 84); break; } Free(ref output); }
                    if (output == 0) Free(ref adapter);
                }
                if (output == 0) throw new InvalidOperationException("That display can't be recorded");
                IntPtr device, context; Ok(D3D11CreateDevice(adapter, 0, 0, 0x820, null, 0, 7, &device, null, &context)); (_device, _context) = (device, context);
                many = As(_device, "9B7E4E00-342C-4106-A19F-4F2704F689F0"); ((delegate* unmanaged<IntPtr, int, int>)F(many, 5))(many, 1);
                IntPtr copies; var formats = stackalloc uint[] { 10, 87 }; var before = SetThreadDpiAwarenessContext(-4); // HDR as it is, or plain color
                try
                {
                    var five = new Guid("80A07424-AB52-42EB-833C-0C42FD282D98"); if (Marshal.QueryInterface(output, in five, out output1) >= 0) Ok(((delegate* unmanaged<IntPtr, IntPtr, uint, uint, uint*, IntPtr*, int>)F(output1, 26))(output1, _device, 0, 2, formats, &copies));
                    else { output1 = As(output, "00cddea8-939b-4b83-a340-a685226666cc"); Ok(((delegate* unmanaged<IntPtr, IntPtr, IntPtr*, int>)F(output1, 22))(output1, _device, &copies)); }
                }
                finally { SetThreadDpiAwarenessContext(before); }
                _copies = copies;
                var size = stackalloc uint[9]; ((delegate* unmanaged<IntPtr, uint*, void>)F(_copies, 7))(_copies, size); int sw = (int)size[0], sh = (int)size[1]; var hdr = size[4] == 10; 

                var side = rotation is 2 or 4; double tw = side ? sh : sw, th = side ? sw : sh, fit = Math.Min(1, Math.Min(1920 / Math.Max(tw, th), 1080 / Math.Min(tw, th))); int w = (int)(tw * fit) & ~1, h = (int)(th * fit) & ~1;
                _last = Texture(sw, sh, 87, 0x28); if (hdr) Tone(sw, sh, Displays.White(new string((char*)desc))); _videoDevice = As(_device, "10EC4D5B-975A-4689-B9E4-D0AAC30FE333"); _videoContext = As(_context, "61F21C45-3C0E-4a74-9CEA-67100D9AD5E4");
                var content = stackalloc uint[] { 0, 60, 1, (uint)sw, (uint)sh, 60, 1, (uint)w, (uint)h, 1 }; IntPtr maker, processor, view; Ok(((delegate* unmanaged<IntPtr, uint*, IntPtr*, int>)F(_videoDevice, 10))(_videoDevice, content, &maker)); _maker = maker;
                Ok(((delegate* unmanaged<IntPtr, IntPtr, uint, IntPtr*, int>)F(_videoDevice, 4))(_videoDevice, _maker, 0, &processor)); _processor = processor;
                var inside = stackalloc uint[] { 0, 1, 0, 0 }; Ok(((delegate* unmanaged<IntPtr, IntPtr, IntPtr, uint*, IntPtr*, int>)F(_videoDevice, 8))(_videoDevice, _last, _maker, inside, &view)); _in = view;
                var outside = stackalloc uint[] { 1, 0, 0, 0 }; for (var i = 0; i < Spares; i++) { _out[i] = Texture(w, h, 103, 0x20); Ok(((delegate* unmanaged<IntPtr, IntPtr, IntPtr, uint*, IntPtr*, int>)F(_videoDevice, 9))(_videoDevice, _out[i], _maker, outside, &view)); _views[i] = view; }
                uint full = 0, tv = 1 << 2 | 1 << 4; ((delegate* unmanaged<IntPtr, IntPtr, uint, uint*, void>)F(_videoContext, 28))(_videoContext, _processor, 0, &full); ((delegate* unmanaged<IntPtr, IntPtr, uint*, void>)F(_videoContext, 15))(_videoContext, _processor, &tv);
                ((delegate* unmanaged<IntPtr, IntPtr, uint, int, void>)F(_videoContext, 37))(_videoContext, _processor, 0, 0); if (rotation > 1) ((delegate* unmanaged<IntPtr, IntPtr, uint, int, int, void>)F(_videoContext, 63))(_videoContext, _processor, 0, 1, rotation - 1);
                lock (clips._lock) { if ((clips._w, clips._h) != (w, h)) clips.Forget(); (clips._w, clips._h) = (w, h); }
                Encoder(clips, w, h);
            }
            finally { Free(ref turn); Free(ref many); Free(ref output1); Free(ref output); Free(ref adapter); Free(ref factory); }
        }

        IntPtr Texture(int w, int h, uint format, uint bind) { var d = stackalloc uint[] { (uint)w, (uint)h, 1, 1, format, 1, 0, 0, bind, 0, 0 }; IntPtr t; Ok(((delegate* unmanaged<IntPtr, uint*, void*, IntPtr*, int>)F(_device, 5))(_device, d, null, &t)); return t; }

        /// <summary>Gets ready to turn HDR into ordinary color that looks the way the screen does.</summary>
        void Tone(int w, int h, double white)
        {
            _raw = Texture(w, h, 10, 8); IntPtr x; Ok(((delegate* unmanaged<IntPtr, IntPtr, void*, IntPtr*, int>)F(_device, 7))(_device, _raw, null, &x)); _rawView = x; Ok(((delegate* unmanaged<IntPtr, IntPtr, void*, IntPtr*, int>)F(_device, 9))(_device, _last, null, &x)); _lastView = x; (_wide, _high) = (w, h);
            var code = "Texture2D t:register(t0);float4 V(uint i:SV_VertexID):SV_Position{return float4(i==1?3:-1,i==2?-3:1,0,1);}float4 P(float4 p:SV_Position):SV_Target{float3 c=max(t.Load(int3(p.xy,0)).rgb/" + white.ToString("0.0###", System.Globalization.CultureInfo.InvariantCulture) + ",0);float m=max(max(c.r,c.g),max(c.b,1));c=lerp(saturate(c),c/m,.5);return float4(c<=.0031308?c*12.92:1.055*pow(c,1/2.4)-.055,1);}";
            foreach (var (entry, kind, slot) in new[] { ("V", "vs_4_0", 12), ("P", "ps_4_0", 15) })
            {
                IntPtr made = 0, wrong = 0; try { Ok(D3DCompile(code, (nuint)code.Length, null, 0, 0, entry, kind, 0, 0, &made, &wrong)); Ok(((delegate* unmanaged<IntPtr, void*, nuint, void*, IntPtr*, int>)F(_device, slot))(_device, ((delegate* unmanaged<IntPtr, void*>)F(made, 3))(made), ((delegate* unmanaged<IntPtr, nuint>)F(made, 4))(made), null, &x)); } finally { Free(ref made); Free(ref wrong); }
                if (slot == 12) _vertex = x; else _pixel = x;
            }
        }
        void Toned()
        {
            var c = _context; var port = stackalloc float[] { 0, 0, _wide, _high, 0, 1 }; IntPtr to = _lastView, from = _rawView, none = 0;
            ((delegate* unmanaged<IntPtr, uint, IntPtr*, IntPtr, void>)F(c, 33))(c, 1, &to, 0); ((delegate* unmanaged<IntPtr, uint, float*, void>)F(c, 44))(c, 1, port); ((delegate* unmanaged<IntPtr, int, void>)F(c, 24))(c, 4); ((delegate* unmanaged<IntPtr, IntPtr, void*, uint, void>)F(c, 11))(c, _vertex, null, 0); ((delegate* unmanaged<IntPtr, IntPtr, void*, uint, void>)F(c, 9))(c, _pixel, null, 0);
            ((delegate* unmanaged<IntPtr, uint, uint, IntPtr*, void>)F(c, 8))(c, 0, 1, &from); ((delegate* unmanaged<IntPtr, uint, uint, void>)F(c, 13))(c, 3, 0); ((delegate* unmanaged<IntPtr, uint, uint, IntPtr*, void>)F(c, 8))(c, 0, 1, &none); ((delegate* unmanaged<IntPtr, uint, IntPtr*, IntPtr, void>)F(c, 33))(c, 1, &none, 0);
        }

        void Encoder(Clips clips, int w, int h)
        {
            IntPtr type = 0, input = 0, active = 0, attrs = 0, extra = 0;
            try
            {
                uint token; IntPtr manager, sink, writer; Ok(MFCreateDXGIDeviceManager(&token, &manager)); _manager = manager; Ok(((delegate* unmanaged<IntPtr, IntPtr, uint, int>)F(_manager, 7))(_manager, _device, token));
                var bits = (uint)Math.Clamp(10_000_000L * w * h / (1920 * 1080), 3_000_000, 10_000_000);
                type = Video(H264, w, h); Set(type, BitRate, bits); Set(type, Profile, 100u); Set(type, KeySpacing, 60u);
                IntPtr take = Marshal.GetComInterfaceForObject(new Taker(clips), typeof(ITaker)); try { Ok(MFCreateSampleGrabberSinkActivate(type, take, &active)); } finally { Marshal.Release(take); }
                Set(active, IgnoreClock, 1u); var kind = new Guid("6ef2a660-47c0-4666-b13d-cbb717f2fa2c"); Ok(((delegate* unmanaged<IntPtr, Guid*, IntPtr*, int>)F(active, 33))(active, &kind, &sink)); _sink = sink;
                Ok(MFCreateAttributes(&attrs, 4)); Set(attrs, Hardware, 1u); Set(attrs, LowLatency, 1u); var k = D3DManager; Ok(((delegate* unmanaged<IntPtr, Guid*, IntPtr, int>)F(attrs, 27))(attrs, &k, _manager)); Ok(MFCreateSinkWriterFromMediaSink(_sink, attrs, &writer)); _writer = writer;
                input = Video(NV12, w, h); Ok(MFCreateAttributes(&extra, 4)); Set(extra, Gop, 60u); Set(extra, BFrames, 0u); Input(_writer, 0, input, extra); Ok(((delegate* unmanaged<IntPtr, int>)F(_writer, 5))(_writer));
            }
            finally { Free(ref extra); Free(ref input); Free(ref attrs); Free(ref active); Free(ref type); }
        }

        /// <summary>Takes the newest picture of the screen, if it changed.</summary>
        public bool Look()
        {
            var info = stackalloc byte[48]; IntPtr found = 0; var hr = ((delegate* unmanaged<IntPtr, uint, byte*, IntPtr*, int>)F(_copies, 8))(_copies, 0, info, &found); if (hr == unchecked((int)0x887A0027)) return false; Ok(hr); // nothing new
            try
            {
                if (*(long*)info == 0 && Ready) return false; var t = As(found, "6f15aaf2-d208-4e89-9ab4-489535d34f9c"); ((delegate* unmanaged<IntPtr, IntPtr, IntPtr, void>)F(_context, 47))(_context, _raw != 0 ? _raw : _last, t); Free(ref t); if (_raw != 0) Toned(); Ready = true; return true;
            }
            finally { Free(ref found); ((delegate* unmanaged<IntPtr, int>)F(_copies, 14))(_copies); }
        }

        public void Send(long at, bool fresh)
        {
            if (fresh || _at < 0)
            {
                _at = (_at + 1) % Spares; var s = stackalloc byte[72]; new Span<byte>(s, 72).Clear(); *(int*)s = 1; *(IntPtr*)(s + 32) = _in;
                Ok(((delegate* unmanaged<IntPtr, IntPtr, IntPtr, uint, uint, byte*, int>)F(_videoContext, 53))(_videoContext, _processor, _views[_at], 0, 1, s));
            }
            IntPtr buffer = 0, sample = 0, flat = 0; var id = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c"); try
            {
                Ok(MFCreateDXGISurfaceBuffer(&id, _out[_at], 0, 0, &buffer)); flat = As(buffer, "7DC9D5F9-9ED9-44ec-9BBF-0600BB589FBB"); uint size; Ok(((delegate* unmanaged<IntPtr, uint*, int>)F(flat, 7))(flat, &size)); ((delegate* unmanaged<IntPtr, uint, int>)F(buffer, 6))(buffer, size);
                sample = Sample(buffer, at, Frame); Ok(((delegate* unmanaged<IntPtr, uint, IntPtr, int>)F(_writer, 6))(_writer, 0, sample));
            }
            finally { Free(ref flat); Free(ref sample); Free(ref buffer); }
        }

        public void Dispose()
        {
            Free(ref _writer); if (_sink != 0) ((delegate* unmanaged<IntPtr, int>)F(_sink, 11))(_sink); Free(ref _sink); Free(ref _manager); for (var i = 0; i < Spares; i++) { Free(ref _views[i]); Free(ref _out[i]); }
            Free(ref _pixel); Free(ref _vertex); Free(ref _lastView); Free(ref _rawView); Free(ref _raw); Free(ref _in); Free(ref _processor); Free(ref _maker); Free(ref _videoContext); Free(ref _videoDevice); Free(ref _last); Free(ref _copies); Free(ref _context); Free(ref _device);
        }
    }

    [ComImport, Guid("8C7B80BF-EE42-4b59-B1DF-55668E1BDCA8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ITaker
    {
        [PreserveSig] int OnClockStart(long a, long b); [PreserveSig] int OnClockStop(long a); [PreserveSig] int OnClockPause(long a); [PreserveSig] int OnClockRestart(long a); [PreserveSig] int OnClockSetRate(long a, float b); [PreserveSig] int OnSetPresentationClock(IntPtr c);
        [PreserveSig] int OnProcessSample(Guid* kind, uint flags, long at, long length, byte* data, uint size); [PreserveSig] int OnShutdown();
    }
    sealed class Taker(Clips clips) : ITaker
    {
        public int OnClockStart(long a, long b) => 0; public int OnClockStop(long a) => 0; public int OnClockPause(long a) => 0; public int OnClockRestart(long a) => 0; public int OnClockSetRate(long a, float b) => 0; public int OnSetPresentationClock(IntPtr c) => 0; public int OnShutdown() => 0;
        public int OnProcessSample(Guid* kind, uint flags, long at, long length, byte* data, uint size) { clips.Got(at, new ReadOnlySpan<byte>(data, (int)size).ToArray()); return 0; }
    }

    // ---------- talking to Windows ----------
    internal static void* F(IntPtr p, int n) => (*(void***)p)[n];
    internal static void Ok(int hr) { if (hr < 0) Marshal.ThrowExceptionForHR(hr); }
    internal static void Free(ref IntPtr p) { if (p != 0) Marshal.Release(p); p = 0; }
    static IntPtr As(IntPtr p, string id) { var g = new Guid(id); Ok(Marshal.QueryInterface(p, in g, out var q)); return q; }
    internal static void Set(IntPtr a, Guid k, uint v) => Ok(((delegate* unmanaged<IntPtr, Guid*, uint, int>)F(a, 21))(a, &k, v));
    static void Set(IntPtr a, Guid k, ulong v) => Ok(((delegate* unmanaged<IntPtr, Guid*, ulong, int>)F(a, 22))(a, &k, v));
    internal static void Set(IntPtr a, Guid k, Guid v) => Ok(((delegate* unmanaged<IntPtr, Guid*, Guid*, int>)F(a, 24))(a, &k, &v));
    static IntPtr Sample(IntPtr buffer, long at, long length) { IntPtr s; Ok(MFCreateSample(&s)); Ok(((delegate* unmanaged<IntPtr, IntPtr, int>)F(s, 42))(s, buffer)); ((delegate* unmanaged<IntPtr, long, int>)F(s, 36))(s, at); ((delegate* unmanaged<IntPtr, long, int>)F(s, 38))(s, length); return s; }
    static uint Stream(IntPtr writer, IntPtr type) { uint n; Ok(((delegate* unmanaged<IntPtr, IntPtr, uint*, int>)F(writer, 3))(writer, type, &n)); return n; }
    static void Input(IntPtr writer, uint stream, IntPtr type, IntPtr extra) => Ok(((delegate* unmanaged<IntPtr, uint, IntPtr, IntPtr, int>)F(writer, 4))(writer, stream, type, extra));
    static IntPtr Video(Guid format, int w, int h)
    {
        IntPtr t; Ok(MFCreateMediaType(&t)); Set(t, Major, Of("vids")); Set(t, Sub, format); Set(t, FrameSize, (ulong)w << 32 | (uint)h); Set(t, FrameRate, 60UL << 32 | 1); Set(t, Aspect, 1UL << 32 | 1); Set(t, Interlace, 2u); Set(t, Matrix, 1u); Set(t, Primaries, 2u); Set(t, Transfer, 5u); Set(t, Range, 2u); return t;
    }
    static IntPtr Audio(uint format, uint perSecond)
    {
        IntPtr t; Ok(MFCreateMediaType(&t)); Set(t, Major, Of("auds")); Set(t, Sub, Of(format)); Set(t, Channels, 2u); Set(t, SampleRate, (uint)Rate); Set(t, SampleBits, 16u); Set(t, BytesPerSecond, perSecond); Set(t, BlockAlign, format == 1 ? 4u : 1u); return t;
    }
    internal static Guid Of(uint n) => new(n, 0, 0x10, 0x80, 0, 0, 0xAA, 0, 0x38, 0x9B, 0x71);
    internal static Guid Of(string four) => Of((uint)(four[0] | four[1] << 8 | four[2] << 16 | four[3] << 24));

    static readonly Guid H264 = Of("H264"), NV12 = Of("NV12"), Mp4 = new("dc6cd05d-b9d0-40ef-bd35-fa622c1ab28a");
    internal static readonly Guid Major = new("48eba18e-f8c9-4687-bf11-0a74c9f96a8f"), Sub = new("f7e34c9a-42e8-4714-b74b-cb29d72c35e5"), Channels = new("37e48bf5-645e-4c5b-89de-ada9e29b696a"), SampleRate = new("5faeeae7-0290-4c31-9e8a-c534f68d9dba"), SampleBits = new("f2deb57f-40fa-4764-aa33-ed4f2d1ff669");
    static readonly Guid BitRate = new("20332624-fb0d-4d9e-bd0d-cbf6786c102e"), Interlace = new("e2724bb8-e676-4806-b4b2-a8d6efb44ccd"), FrameSize = new("1652c33d-d6b2-4012-b834-72030849a37d"), FrameRate = new("c459a2e8-3d2c-4e44-b132-fee5156c7bb0"), Aspect = new("c6376a1e-8d0a-4027-be45-6d9a0ad39bb6"),
        Profile = new("ad76a80b-2d5c-4e0b-b375-64e520137036"), SequenceHeader = new("3c036de7-3ad0-4c9e-9216-ee6d6ac21cb3"), KeySpacing = new("c16eb52b-73a1-476f-8d62-839d6a020652"), Matrix = new("3e23d450-2c75-4d25-a00e-b91670d12327"), Primaries = new("dbfbe4d7-0740-4ee0-8192-850ab0e21935"), Transfer = new("5fb0fce9-be5c-4935-a811-ec838f8eed93"), Range = new("c21b8ee5-b956-4071-8daf-325edf5cab11"),
        BlockAlign = new("322de230-9eeb-43bd-ab7a-ff412251541d"), BytesPerSecond = new("1aab75c8-cfef-451c-ab95-ac034b8e1731"), Hardware = new("a634a91c-822b-41b9-a494-4de4643612b0"), D3DManager = new("ec822da2-e1e9-4b29-a0d8-563c719f5269"), LowLatency = new("9c27891a-ed7a-40e1-88e8-b22727a024ee"), IgnoreClock = new("0efda2c0-2b69-4e2e-ab8d-46dcbff7d25d"),
        CleanPoint = new("9cdf01d8-a0f0-43ba-b077-eaa06cbd728a"), ContainerType = new("150ff23f-4abc-478b-ac4f-e1916fba1cca"), Gop = new("95f31b26-95a4-41aa-9303-246a7fc6eef1"), BFrames = new("8d390aac-dc5c-4200-b57f-814d04babab2");

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint how);
    [DllImport("kernel32.dll")] static extern IntPtr CreateWaitableTimerExW(IntPtr a, IntPtr b, uint c, uint d);
    [DllImport("kernel32.dll")] static extern bool SetWaitableTimer(IntPtr t, long* due, int a, IntPtr b, IntPtr c, int d);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr how);
    [DllImport("d3dcompiler_47.dll", CharSet = CharSet.Ansi)] static extern int D3DCompile(string code, nuint size, string? name, IntPtr defines, IntPtr include, string entry, string target, uint a, uint b, IntPtr* made, IntPtr* wrong);
    [DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(Guid* id, IntPtr* factory);
    [DllImport("d3d11.dll")] static extern int D3D11CreateDevice(IntPtr adapter, int type, IntPtr software, uint flags, void* levels, uint n, uint sdk, IntPtr* device, void* level, IntPtr* context);
    [DllImport("mfplat.dll")] internal static extern int MFStartup(uint version, uint flags);
    [DllImport("mfplat.dll")] internal static extern int MFCreateAttributes(IntPtr* a, uint n);
    [DllImport("mfplat.dll")] internal static extern int MFCreateMediaType(IntPtr* t);
    [DllImport("mfplat.dll")] static extern int MFCreateSample(IntPtr* s);
    [DllImport("mfplat.dll")] static extern int MFCreateMemoryBuffer(uint size, IntPtr* b);
    [DllImport("mfplat.dll")] static extern int MFCreateDXGIDeviceManager(uint* token, IntPtr* m);
    [DllImport("mfplat.dll")] static extern int MFCreateDXGISurfaceBuffer(Guid* id, IntPtr texture, uint n, int bottomUp, IntPtr* b);
    [DllImport("mf.dll")] static extern int MFCreateSampleGrabberSinkActivate(IntPtr type, IntPtr taker, IntPtr* active);
    [DllImport("mfreadwrite.dll")] static extern int MFCreateSinkWriterFromMediaSink(IntPtr sink, IntPtr attrs, IntPtr* writer);
    [DllImport("mfreadwrite.dll")] static extern int MFCreateSinkWriterFromURL(char* file, IntPtr stream, IntPtr attrs, IntPtr* writer);
}
