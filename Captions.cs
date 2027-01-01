using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using Whisper.net;

namespace Winii;

public record Cue(double S, double E, string T);

/// <summary>Writes captions for videos with Whisper, a free speech program that runs on this PC. Nothing is sent anywhere; its speech file is downloaded once.</summary>
public static class Captions
{
    const string From = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin", Print = "AE85E4A935D7A567BD102FE55AFC16BB595BDB618E11B2FC7591BC08120411BB"; const long Size = 190_085_487;
    static readonly string Dir = Path.Combine(Store.Dir, "captions"), Model = Path.Combine(Dir, "speech.bin");
    public static bool Ready => File.Exists(Model) && new FileInfo(Model).Length == Size;

    public static async Task Get(Action<int> tell, CancellationToken stop)
    {
        var from = From;
#if DEBUG
        from = Environment.GetEnvironmentVariable("WINII_SPEECH_URL") ?? from;
#endif
        Directory.CreateDirectory(Dir); var part = Model + ".part"; using var web = new HttpClient { Timeout = Timeout.InfiniteTimeSpan }; web.DefaultRequestHeaders.UserAgent.ParseAdd("Winii");
        try
        {
            using var r = await web.GetAsync(from, HttpCompletionOption.ResponseHeadersRead, stop); r.EnsureSuccessStatusCode(); await using var s = await r.Content.ReadAsStreamAsync(stop); using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            await using (var f = File.Create(part))
            {
                var b = new byte[1 << 17]; long got = 0; var told = -1; while (true)
                {
                    using var slow = CancellationTokenSource.CreateLinkedTokenSource(stop); slow.CancelAfter(30000); int n; try { n = await s.ReadAsync(b, slow.Token); } catch (OperationCanceledException) when (!stop.IsCancellationRequested) { throw new IOException("the internet stopped answering"); }
                    if (n == 0) break; await f.WriteAsync(b.AsMemory(0, n), stop); hash.AppendData(b, 0, n); got += n; var now = (int)(got * 100 / Size); if (now != told) tell(told = now); if (got > Size) break;
                }
            }
            if (Convert.ToHexString(hash.GetHashAndReset()) != Print) throw new IOException("the file didn't arrive whole"); File.Move(part, Model, true);
        }
        catch { try { File.Delete(part); } catch (IOException) { } throw; }
    }

    // Kept by what the video is, not what it's called, so a new name keeps its captions
    static string Kept(string video) { var i = new FileInfo(video); return Path.Combine(Dir, $"{i.Length:x}-{i.LastWriteTimeUtc.Ticks:x}.json"); }
    public static List<Cue>? Had(string video) { try { return File.Exists(Kept(video)) ? JsonSerializer.Deserialize<List<Cue>>(File.ReadAllText(Kept(video)), Store.Json) : null; } catch (Exception ex) when (ex is IOException or JsonException) { return null; } }

    /// <summary>Listens to the whole video and hands over captions as they're made.</summary>
    public static async Task<List<Cue>> Make(string video, Action<List<Cue>> tell, CancellationToken stop)
    {
        var all = new List<Cue>(); using var factory = WhisperFactory.FromPath(Model); var start = 0.0; var told = Environment.TickCount64;
        foreach (var part in Sound(video, 16000 * 300))
        {
            stop.ThrowIfCancellationRequested(); var long_ = part.Length / 16000.0; var loud = 0f; foreach (var v in part) loud = Math.Max(loud, Math.Abs(v));
            if (loud > .003f)
            {
                await using var listen = factory.CreateBuilder().WithLanguageDetection().WithThreads(Math.Clamp(Environment.ProcessorCount / 2, 1, 8)).WithTokenTimestamps().SplitOnWord().WithMaxSegmentLength(64).WithNoContext().Build();
                await foreach (var s in listen.ProcessAsync(part, stop))
                {
                    var t = s.Text.Trim(); if (!Words(t)) continue; var c = new Cue(Math.Round(start + s.Start.TotalSeconds, 2), Math.Round(start + Math.Min(s.End.TotalSeconds, long_), 2), t); if (c.E <= c.S) continue; all.Add(c);
                    if (Environment.TickCount64 - told > 400) { told = Environment.TickCount64; tell(all.ToList()); }
                }
            }
            start += long_;
        }
        Directory.CreateDirectory(Dir); File.WriteAllText(Kept(video), JsonSerializer.Serialize(all, Store.Json)); return all;
    }
    /// <summary>Notes about noises, such as [Music] or (gunfire), aren't words.</summary>
    static bool Words(string t) => System.Text.RegularExpressions.Regex.Replace(t, @"\[[^\]]*\]?|\([^)]*\)?|\*[^*]*\*?|[♪♫]", "").Any(char.IsLetterOrDigit);

    /// <summary>A video's sound as 16,000 numbers a second, in parts.</summary>
    static IEnumerable<float[]> Sound(string file, int size)
    {
        var r = new Reader(file); try
        {
            if (!r.Has) yield break; var part = new List<float>(size); while (r.Next(part)) if (part.Count >= size) { yield return part.ToArray(); part.Clear(); }
            if (part.Count > 1600) { while (part.Count < 17600) part.Add(0); yield return part.ToArray(); } // it needs at least a second
        }
        finally { r.Close(); }
    }
    sealed unsafe class Reader
    {
        IntPtr _reader; readonly uint _rate, _sides; public readonly bool Has; double _sum; int _n; uint _at; const uint Audio = 0xFFFFFFFD;
        public Reader(string file)
        {
            Clips.Ok(Clips.MFStartup(0x20070, 0)); IntPtr r, type = 0; fixed (char* f = file) Clips.Ok(MFCreateSourceReaderFromURL(f, 0, &r)); _reader = r;
            try
            {
                ((delegate* unmanaged<IntPtr, uint, int, int>)Clips.F(r, 4))(r, 0xFFFFFFFE, 0); if (((delegate* unmanaged<IntPtr, uint, int, int>)Clips.F(r, 4))(r, Audio, 1) < 0) return;
                Clips.Ok(Clips.MFCreateMediaType(&type)); Clips.Set(type, Clips.Major, Clips.Of("auds")); Clips.Set(type, Clips.Sub, Clips.Of(3)); Clips.Ok(((delegate* unmanaged<IntPtr, uint, uint*, IntPtr, int>)Clips.F(r, 7))(r, Audio, null, type)); Clips.Free(ref type);
                IntPtr now; Clips.Ok(((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)Clips.F(r, 6))(r, Audio, &now)); type = now; uint v; var k = Clips.SampleRate; Clips.Ok(((delegate* unmanaged<IntPtr, Guid*, uint*, int>)Clips.F(type, 7))(type, &k, &v)); _rate = v; k = Clips.Channels; Clips.Ok(((delegate* unmanaged<IntPtr, Guid*, uint*, int>)Clips.F(type, 7))(type, &k, &v)); _sides = v; Has = _rate >= 8000 && _sides > 0;
            }
            catch { Close(); throw; }
            finally { Clips.Free(ref type); }
        }
        public bool Next(List<float> into)
        {
            IntPtr sample = 0, buffer = 0; uint flags; try
            {
                Clips.Ok(((delegate* unmanaged<IntPtr, uint, uint, uint*, uint*, long*, IntPtr*, int>)Clips.F(_reader, 9))(_reader, Audio, 0, null, &flags, null, &sample)); if ((flags & 3) != 0) return false; if (sample == 0) return true;
                Clips.Ok(((delegate* unmanaged<IntPtr, IntPtr*, int>)Clips.F(sample, 41))(sample, &buffer)); float* d; uint size; Clips.Ok(((delegate* unmanaged<IntPtr, float**, void*, uint*, int>)Clips.F(buffer, 3))(buffer, &d, null, &size));
                for (long i = 0, n = size / 4 / _sides; i < n; i++)
                {
                    for (var c = 0; c < _sides; c++) _sum += d[i * _sides + c] / _sides; _n++; _at += 16000;
                    while (_at >= _rate) { _at -= _rate; into.Add((float)(_n > 0 ? _sum / _n : into.Count > 0 ? into[^1] : 0)); _sum = 0; _n = 0; }
                }
                ((delegate* unmanaged<IntPtr, int>)Clips.F(buffer, 4))(buffer); return true;
            }
            finally { Clips.Free(ref buffer); Clips.Free(ref sample); }
        }
        public void Close() => Clips.Free(ref _reader);
        [DllImport("mfreadwrite.dll")] static extern int MFCreateSourceReaderFromURL(char* file, IntPtr attrs, IntPtr* reader);
    }
}
