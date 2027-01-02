using System.Diagnostics;
using System.IO;
using System.Net.Http;

namespace Winii;

// SignalRGB, the program for colored lights: opens it, or gets it from its own site
public partial class MainWindow
{
    static readonly string RgbUrl =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_RGB_URL") ??
#endif
        "https://release.signalrgb.com/Install_SignalRgb.exe"; // always the newest version
    static readonly HttpClient RgbHttp = new();
    int _rgbPercent = -1; string? _rgbSetup;

    void SendRgb() => Send(new { type = "rgb", percent = _rgbPercent, ready = _rgbSetup != null, here = AppLinks.Installed().ContainsKey("signalrgb") });

    async Task RgbDo(string op)
    {
        if (op == "open") { AppLinks.Forget(); if (AppLinks.Installed().TryGetValue("signalrgb", out var run)) HandTo(run, default); else Toast("SignalRGB isn't installed anymore", true); SendRgb(); return; }
        if (op == "install" && _rgbSetup is { } setup)
        {
            if (!File.Exists(setup)) { _rgbSetup = null; SendRgb(); Toast("The download isn't there anymore. Download it again", true); return; }
            HandTo(setup, default); _ = RgbWatch(); return;
        }
        if (op != "get" || _rgbPercent >= 0) return;
        var file = Path.Combine(CtDownloads, "Install_SignalRgb.exe"); for (var n = 2; File.Exists(file); n++) file = Path.Combine(CtDownloads, $"Install_SignalRgb ({n}).exe"); var part = file + ".part";
        _rgbPercent = 0; SendRgb();
        try
        {
            using (var res = await RgbHttp.GetAsync(RgbUrl, HttpCompletionOption.ResponseHeadersRead))
            {
                res.EnsureSuccessStatusCode(); var size = res.Content.Headers.ContentLength ?? 0; long done = 0; var b = new byte[1 << 17];
                await using (var from = await res.Content.ReadAsStreamAsync()) await using (var to = File.Create(part))
                    for (int n; (n = await from.ReadAsync(b).AsTask().WaitAsync(TimeSpan.FromSeconds(60))) > 0;)
                    {
                        if (done == 0 && (n < 2 || b[0] != 'M' || b[1] != 'Z')) throw new IOException("Not a program");
                        await to.WriteAsync(b.AsMemory(0, n)); done += n; var now = size > 0 ? (int)(done * 100 / size) : 0; if (now != _rgbPercent) { _rgbPercent = now; SendRgb(); }
                    }
                if (done == 0 || (size > 0 && done != size)) throw new IOException("It stopped early");
            }
            File.Move(part, file); try { await File.WriteAllTextAsync(file + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n"); } catch (Exception e) when (e is IOException or NotSupportedException or ArgumentException) { Debug.WriteLine(e); } // so Windows checks it before it opens
            _rgbSetup = file; Toast("SignalRGB is in your Downloads folder");
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or UnauthorizedAccessException or TimeoutException or TaskCanceledException)
        {
            App.Note(ex); try { File.Delete(part); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Debug.WriteLine(e); }
            Toast("SignalRGB didn't download. Check your internet and try again", true);
        }
        finally { _rgbPercent = -1; SendRgb(); }
    }

    bool _rgbWatching;
    /// <summary>The button changes to open it once its setup is done.</summary>
    async Task RgbWatch()
    {
        if (_rgbWatching) return; _rgbWatching = true;
        try { for (var i = 0; i < 300; i++) { await Task.Delay(2000); AppLinks.Forget(); if (AppLinks.Installed().ContainsKey("signalrgb")) { _rgbSetup = null; SendRgb(); return; } } }
        finally { _rgbWatching = false; }
    }
}
