using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Microsoft.Win32;
using Windows.Media.Effects;
using Windows.Media.MediaProperties;
using Windows.Media.Transcoding;
using Windows.Storage;

namespace Winii;

// Clips of the last 30 seconds, captions, and adding, cutting and cropping videos
public partial class MainWindow
{
    bool Off(string key) => _store.Settings[key] is JsonValue v && v.TryGetValue(out bool on) && !on;
    bool IsOn(string key) => _store.Settings[key] is JsonValue v && v.TryGetValue(out bool on) && on;

    // ---------- the last 30 seconds ----------
    Clips? _clips; string? _clipGame; IntPtr _clipSeen; bool _clipIs, _pressing; int _clipTick;
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);

    /// <summary>Keeps the newest 30 seconds only while a game is running and the switch is on.</summary>
    void ClipsCheck(bool again = false)
    {
        var want = _on.Count > 0 && !Off("clips"); if (_clips != null && (!want || again)) { _clips.Stop(); _clips = null; _clipGame = null; }
        if (want && _clips == null) { _clips = new Clips(IsOn("clipMic")); _clipSeen = 0; }
    }
    /// <summary>Tells the recorder which window is the game. Anything else in front is never recorded.</summary>
    void ClipsFollow()
    {
        if (_clips == null || _clipTick++ % 4 != 0) return; var (window, pid, exe) = Gallery.FrontProgram();
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_FRONT") != null && _on.Values.FirstOrDefault().Own is { HasExited: false } only) { only.Refresh(); (window, pid) = (only.MainWindowHandle, only.Id); }
#endif
        if (window == _clipSeen && _clipIs) return; _clipSeen = window; var id = window == 0 || _menu != null ? null : GameIn(pid, exe); _clipIs = id != null;
        if (id != null && _clipGame != null && id != _clipGame) _clips.Fresh(); if (id != null) _clipGame = id; _clips.Follow(id != null ? window : 0);
    }

    /// <summary>A quick press takes a screenshot. Holding it saves a clip.</summary>
    async Task PressShot()
    {
        if (Off("clips")) { await Screenshot(); return; } if (_pressing) return; _pressing = true;
        try
        {
            for (var t = Environment.TickCount64; Environment.TickCount64 - t < 550; await Task.Delay(15)) if ((GetAsyncKeyState(0xC0) & 0x8000) == 0) { await Screenshot(); return; }
            await SaveClip();
        }
        finally { _pressing = false; }
    }
    async Task SaveClip()
    {
        if (_clips is not { } clips || _clipGame is not { } id) { Send(new { type = "clipped", text = "Clips only work while you're playing a game you opened from Winii" }); return; }
        try
        {
            var name = _games.TryGetValue(id, out var g) ? g.Name : "Clip"; var file = Gallery.New(name, ".mp4"); var part = file + ".part";
            bool saved; try { saved = await Task.Run(() => clips.Save(part)); if (saved) File.Move(part, file); } finally { if (File.Exists(part)) try { File.Delete(part); } catch (IOException) { } }
            Send(new { type = "clipped", ok = saved, text = saved ? null : clips.Trouble != null ? "Windows won't let Winii record this game" : "There's nothing to save yet. Try again in a few seconds" }); if (saved) SendPhotos();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or COMException or InvalidOperationException or OutOfMemoryException) { Send(new { type = "clipped", text = "The clip couldn't be saved: " + ex.Message }); }
    }

    // ---------- adding videos ----------
    async Task AddFiles(bool videos)
    {
        string[] types = videos ? [".mp4", ".m4v", ".webm", ".mov"] : [".png", ".jpg", ".jpeg", ".jfif", ".gif", ".webp"], files;
        var d = new OpenFileDialog { Title = videos ? "Add videos" : "Add pictures", Filter = (videos ? "Videos|" : "Pictures and GIFs|") + string.Join(';', types.Select(t => "*" + t)), Multiselect = true };
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_PICK") is { Length: > 0 } test) files = (File.Exists(test + ".txt") ? File.ReadAllText(test + ".txt") : test).Split('|'); else
#endif
        { if (d.ShowDialog(this) != true) return; files = d.FileNames; }
        if (files.Any(f => !types.Contains(Path.GetExtension(f).ToLowerInvariant()))) throw new Exception(videos ? "Winii can only add MP4, WebM and MOV videos" : "Winii can only add PNG, JPG, GIF and WebP pictures");
        var big = files.Sum(f => new FileInfo(f).Length) > 200_000_000; if (big) Toast(!videos ? "Adding your pictures…" : files.Length == 1 ? "Adding your video…" : "Adding your videos…"); string? first = null;
        foreach (var f in files) { var now = await Task.Run(() => Gallery.Bring(f)); first ??= now; }
        SendPhotos(); Send(new { type = "filesAdded", videos, file = first, n = files.Length });
    }

    // ---------- captions ----------
    CancellationTokenSource? _captioning, _speech;
    async Task CaptionsDo(string op, string name)
    {
        if (op == "stop") { _captioning?.Cancel(); return; }
        if (op == "stopGet") { _speech?.Cancel(); return; }
        if (op == "get")
        {
            if (_speech != null) return; using var stop = _speech = new();
            try { await Captions.Get(p => Dispatcher.InvokeAsync(() => Send(new { type = "speech", percent = p })), stop.Token); Send(new { type = "speech", ready = true }); }
            catch (OperationCanceledException) { Send(new { type = "speech" }); }
            catch (Exception ex) when (ex is IOException or System.Net.Http.HttpRequestException or UnauthorizedAccessException) { Send(new { type = "speech", error = "The download stopped: " + ex.Message }); }
            finally { _speech = null; }
            return;
        }
        if (Gallery.Find(name) is not { } full || !Gallery.IsVideo(full)) return; if (Captions.Had(full) is { } had) { Send(new { type = "captions", file = name, cues = had, done = true }); return; }
        if (new[] { "vcomp140.dll", "msvcp140.dll", "vcruntime140_1.dll" }.Any(f => !File.Exists(Path.Combine(Environment.SystemDirectory, f)))) { Send(new { type = "captions", file = name, error = "Captions need Microsoft's free Visual C++ Redistributable, which isn't on this PC" }); return; }
        if (!Captions.Ready) { Send(new { type = "captions", file = name, need = true }); return; }
        _captioning?.Cancel(); var mine = _captioning = new CancellationTokenSource();
        try { var all = await Task.Run(() => Captions.Make(full, l => Dispatcher.InvokeAsync(() => { if (!mine.IsCancellationRequested) Send(new { type = "captions", file = name, cues = l }); }), mine.Token)); if (!mine.IsCancellationRequested) Send(new { type = "captions", file = name, cues = all, done = true }); }
        catch (OperationCanceledException) { }
        catch (Exception ex) { App.Note(ex); if (!mine.IsCancellationRequested) Send(new { type = "captions", file = name, error = ex is DllNotFoundException or FileNotFoundException or TypeInitializationException ? "This PC can't run the captions program" : "Captions couldn't be made for this video" }); }
    }

    // ---------- cutting and cropping. The original always stays ----------
    CancellationTokenSource? _editing;
    async Task EditVideo(string full, JsonObject m)
    {
        if (_editing != null) return; using var stop = _editing = new(); double N(string k) => (double)m[k]!; var to = Gallery.New(Path.GetFileNameWithoutExtension(full), ".mp4", false); var part = Path.Combine(Path.GetDirectoryName(to)!, "." + Guid.NewGuid().ToString("N")[..8] + ".part");
        try
        {
            var from = await StorageFile.GetFileFromPathAsync(full); var was = await MediaEncodingProfile.CreateFromFileAsync(from); var info = await from.Properties.GetVideoPropertiesAsync(); if (was.Video is not { Width: > 0 } v) throw new IOException("Windows can't open this video");
            // The size as it's shown, which for phone videos is turned from how it's kept
            var turned = info.Orientation is Windows.Storage.FileProperties.VideoOrientation.Rotate90 or Windows.Storage.FileProperties.VideoOrientation.Rotate270; double W = m["vw"] is { } a ? (double)a : turned ? v.Height : v.Width, H = m["vh"] is { } b ? (double)b : turned ? v.Width : v.Height;
            int w = Math.Max(2, (int)Math.Round(N("w") * W / 2) * 2), h = Math.Max(2, (int)Math.Round(N("h") * H / 2) * 2); double left = Math.Clamp(Math.Round(N("x") * W), 0, Math.Max(0, W - w)), top = Math.Clamp(Math.Round(N("y") * H), 0, Math.Max(0, H - h));
            var fps = v.FrameRate is { Numerator: > 0, Denominator: > 0 } r ? r.Numerator / (double)r.Denominator : 30; if (fps is < 5 or > 240) fps = 30;
            var length = info.Duration.TotalSeconds; double start = Math.Clamp(N("start"), 0, Math.Max(0, length - .1)), end = Math.Clamp(N("end"), start + .1, Math.Max(start + .1, length)); var folder = await StorageFolder.GetFolderFromPathAsync(Path.GetDirectoryName(part)!); var told = -1;
            async Task<StorageFile> Make(StorageFile video, string name, Windows.Foundation.Rect? crop, double wide, double high, double good, int from100, int to100)
            {
                var change = new MediaTranscoder { AlwaysReencode = true, HardwareAccelerationEnabled = false }; // the graphics card can freeze on tall videos
                if (video == from) { change.TrimStartTime = TimeSpan.FromSeconds(start); if (end < length - .03) change.TrimStopTime = TimeSpan.FromSeconds(end); }
                if (crop is { } area) { var effect = new VideoTransformEffectDefinition { CropRectangle = area, OutputSize = new Windows.Foundation.Size(wide, high) }; change.AddVideoEffect(effect.ActivatableClassId, true, effect.Properties); }
                var make = MediaEncodingProfile.CreateMp4(VideoEncodingQuality.HD1080p); (make.Video.Width, make.Video.Height) = video == from && turned ? ((uint)high, (uint)wide) : ((uint)wide, (uint)high); // Windows turns the size along with the picture
                make.Video.PixelAspectRatio.Numerator = make.Video.PixelAspectRatio.Denominator = 1;
                (make.Video.FrameRate.Numerator, make.Video.FrameRate.Denominator) = ((uint)Math.Round(fps * 1000), 1000); make.Video.Bitrate = (uint)Math.Clamp(wide * high * fps * good, 1_500_000, 60_000_000); if (was.Audio == null) make.Audio = null;
                var file = await folder.CreateFileAsync(name); var ready = await change.PrepareFileTranscodeAsync(video, file, make); if (!ready.CanTranscode) throw new IOException("Windows can't change this kind of video");
                var work = ready.TranscodeAsync(); work.Progress = (_, p) => { var n = from100 + (int)(p * (to100 - from100) / 100); if (n > told) { told = n; Dispatcher.InvokeAsync(() => Send(new { type = "editing", percent = n })); } }; await work.AsTask(stop.Token); return file;
            }
            var cut = w < W - 1 || h < H - 1; var area = new Windows.Foundation.Rect(left, top, Math.Min(w, W - left), Math.Min(h, H - top));
            // Windows doesn't crop a turned video right, so that one is stood up first
            if (cut && info.Orientation != Windows.Storage.FileProperties.VideoOrientation.Normal) await Make(await Make(from, Path.GetFileName(part) + "1.part", null, (int)W & ~1, (int)H & ~1, .2, 0, 50), Path.GetFileName(part), area, w, h, .09, 50, 100);
            else await Make(from, Path.GetFileName(part), cut ? area : null, w, h, .09, 0, 100); File.Move(part, to); Send(new { type = "edited", file = Path.GetFileName(to) }); SendPhotos();
        }
        catch (OperationCanceledException) { Send(new { type = "edited" }); }
        catch (Exception ex) { App.Note(ex); Send(new { type = "edited", error = ex is IOException ? ex.Message : "Windows couldn't change this video" }); }
        finally { _editing = null; _ = Task.Run(async () => { foreach (var f in new[] { part, part + "1.part" }) for (var i = 0; i < 20 && File.Exists(f); i++) try { File.Delete(f); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { await Task.Delay(300); } }); } // Windows holds on to it for a moment after stopping
    }
    void EditPicture(string full, JsonObject m)
    {
        var type = m["png"]?.GetValue<bool>() == true ? ".png" : ".jpg"; var to = Gallery.New(Path.GetFileNameWithoutExtension(full), type, false); File.WriteAllBytes(to, Convert.FromBase64String(m["data"]!.ToString())); Send(new { type = "edited", file = Path.GetFileName(to) }); SendPhotos();
    }
}
