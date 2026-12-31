using System.IO;
using System.Runtime.InteropServices.WindowsRuntime;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace Winii;

/// <summary>What the Spotify app is playing, from Windows' own media controls. This works without signing in to anything.</summary>
public sealed class Media(Action<object?> changed)
{
    GlobalSystemMediaTransportControlsSessionManager? _all; GlobalSystemMediaTransportControlsSession? _one;
    readonly SemaphoreSlim _turn = new(1, 1); int _asked; string _song = ""; public bool Playing { get; private set; } public string Song => _song;
    public byte[]? Cover { get; private set; }

    static bool Ours(string app)
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_MEDIA") is { } test) return app.Contains(test, StringComparison.OrdinalIgnoreCase); // a stand-in player
#endif
        return app.Contains("spotify", StringComparison.OrdinalIgnoreCase);
    }

    public async Task Start()
    {
        try { _all = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync(); }
        catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { return; } // Windows N editions without media features
        _all.SessionsChanged += (_, _) => Refresh(); Refresh();
    }

    // Windows sends these in bursts, so only the last of each burst is answered
    async void Refresh()
    {
        var mine = Interlocked.Increment(ref _asked); await Task.Delay(120); if (mine != _asked) return;
        await _turn.WaitAsync();
        try { changed(await Read()); }
        catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or IOException or OperationCanceledException) { } // the app closed while being asked
        finally { _turn.Release(); }
    }

    async Task<object?> Read()
    {
        var now = _all!.GetSessions().FirstOrDefault(s => Ours(s.SourceAppUserModelId));
        if (now?.SourceAppUserModelId != _one?.SourceAppUserModelId || now == null) _one = null;
        if (now == null) { _song = ""; Cover = null; Playing = false; return null; }
        if (_one == null)
        {
            _one = now;
            now.MediaPropertiesChanged += (_, _) => Refresh(); now.PlaybackInfoChanged += (_, _) => Refresh(); now.TimelinePropertiesChanged += (_, _) => Refresh();
        }
        var info = await _one.TryGetMediaPropertiesAsync(); if (info == null || string.IsNullOrEmpty(info.Title)) return null;
        var play = _one.GetPlaybackInfo(); var time = _one.GetTimelineProperties();
        var song = info.Title + "\n" + info.Artist;
        if (song != _song || Cover == null) { Cover = info.Thumbnail == null ? null : await Bytes(info.Thumbnail); _song = song; }
        var playing = Playing = play.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
        // Windows gives the place in the song as of some moment, so bring it up to now
        var place = time.Position + (playing && time.LastUpdatedTime.Year > 2000 ? DateTimeOffset.Now - time.LastUpdatedTime : TimeSpan.Zero);
        return new
        {
            title = info.Title, artist = info.Artist, album = info.AlbumTitle, playing, at = Math.Clamp(place.TotalSeconds, 0, Math.Max(0, time.EndTime.TotalSeconds)), length = time.EndTime.TotalSeconds,
            shuffle = Tells(play) ? play.IsShuffleActive == true : _shuffle ?? false, loop = Tells(play) ? Word(play.AutoRepeatMode) : _loop ?? "off", next = play.Controls.IsNextEnabled, previous = play.Controls.IsPreviousEnabled, cover = Cover == null ? null : "/playing?v=" + Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(Cover))[..10]
        };
    }

    static async Task<byte[]?> Bytes(IRandomAccessStreamReference picture)
    {
        using var s = await picture.OpenReadAsync(); if (s.Size is 0 or > 4_000_000) return null;
        var buffer = new Windows.Storage.Streams.Buffer((uint)s.Size); await s.ReadAsync(buffer, (uint)s.Size, InputStreamOptions.None); return buffer.ToArray();
    }

    // Whether it shuffles or loops, for versions of Spotify that don't tell Windows. Spotify itself is asked then
    bool? _shuffle; string? _loop; bool _deaf; public bool Silent => _one?.GetPlaybackInfo() is { } p && !Tells(p);
    bool Tells(GlobalSystemMediaTransportControlsSessionPlaybackInfo p) => !_deaf && p.IsShuffleActive != null && p.AutoRepeatMode != null && p.Controls.IsShuffleEnabled && p.Controls.IsRepeatEnabled;
    static string Word(Windows.Media.MediaPlaybackAutoRepeatMode? r) => r == Windows.Media.MediaPlaybackAutoRepeatMode.Track ? "song" : r == Windows.Media.MediaPlaybackAutoRepeatMode.List ? "list" : "off";
    public void Remember(bool? shuffle, string? loop) { _shuffle = shuffle ?? _shuffle; _loop = loop ?? _loop; Refresh(); }

    /// <summary>Jumps to a place in the song, in seconds. False means Windows couldn't do it.</summary>
    public async Task<bool> Seek(double to)
    {
        if (_one is not { } s) return false;
        try
        {
            if (!s.GetPlaybackInfo().Controls.IsPlaybackPositionEnabled || !await s.TryChangePlaybackPositionAsync((long)(to * TimeSpan.TicksPerSecond))) return false;
            for (var i = 0; i < 15; i++) { await Task.Delay(100); var t = s.GetTimelineProperties(); if (Math.Abs(t.Position.TotalSeconds - to) < 4) return true; } return false;
        }
        catch (System.Runtime.InteropServices.COMException) { return false; }
    }

    /// <summary>Sets shuffling (on or off) or looping (off, list or song). False means Windows couldn't do it.</summary>
    public async Task<bool> Set(string what, string to)
    {
        if (_one is not { } s) return false;
        string Now() { var p = s.GetPlaybackInfo(); return what == "shuffle" ? p.IsShuffleActive == true ? "on" : "off" : Word(p.AutoRepeatMode); }
        try
        {
            if (Silent) return false; if (Now() == to) return true;
            if (!(what == "shuffle" ? await s.TryChangeShuffleActiveAsync(to == "on") : await s.TryChangeAutoRepeatModeAsync(to == "song" ? Windows.Media.MediaPlaybackAutoRepeatMode.Track : to == "list" ? Windows.Media.MediaPlaybackAutoRepeatMode.List : Windows.Media.MediaPlaybackAutoRepeatMode.None))) { _deaf = true; return false; }
            for (var i = 0; i < 8; i++) { await Task.Delay(100); if (Now() == to) return true; } _deaf = true; return false; // some players say yes and do nothing
        }
        catch (System.Runtime.InteropServices.COMException) { return false; }
    }

    public async Task Do(string what)
    {
        if (_one is not { } s) return;
        try { _ = what switch { "toggle" => await s.TryTogglePlayPauseAsync(), "next" => await s.TrySkipNextAsync(), "previous" => await s.TrySkipPreviousAsync(), _ => false }; }
        catch (System.Runtime.InteropServices.COMException) { }
    }
}
