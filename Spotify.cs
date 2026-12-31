using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Winii;

/// <summary>
/// The user's Spotify library through Spotify's public Web API. Signing in happens in the user's own browser on Spotify's site
/// (PKCE, so there is no secret), and sound always comes from the Spotify app.
/// </summary>
public sealed class Spotify
{
    const string Scopes = "playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private user-library-read user-library-modify user-follow-read user-read-playback-state user-modify-playback-state ugc-image-upload";
    public const string Redirect = "http://127.0.0.1:8888/callback";
    static readonly HttpClient Web = new() { Timeout = TimeSpan.FromSeconds(25) };
    public string? App, Refresh; public Action<string?>? RefreshChanged; public Action? Front; // Front: brings Winii back after the Spotify app opens
    string? _token, _me; DateTime _until; readonly SemaphoreSlim _one = new(1, 1); CancellationTokenSource? _signing;
    static string Api = "https://api.spotify.com/v1", Accounts = "https://accounts.spotify.com"; static bool _test;

    static Spotify()
    {
        Web.DefaultRequestHeaders.UserAgent.ParseAdd("Winii/1.0");
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_SPOTIFY_URL") is { } test) { Api = test + "/v1"; Accounts = test; _test = true; }
#endif
    }

    // ---------- signing in ----------
    static string Url64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public async Task SignIn(Action<string> open)
    {
        _signing?.Cancel(); var stop = _signing = new CancellationTokenSource(TimeSpan.FromMinutes(5));
        var verifier = Url64(RandomNumberGenerator.GetBytes(48)); var state = Url64(RandomNumberGenerator.GetBytes(16));
        var door = new TcpListener(IPAddress.Loopback, 0); door.Start(); // Spotify accepts any port here
        try
        {
            var back = $"http://127.0.0.1:{((IPEndPoint)door.LocalEndpoint).Port}/callback";
            void Go(string url) { if (_test) _ = Web.GetAsync(url); else open(url); } // tests don't use the browser
            Go($"{Accounts}/authorize?response_type=code&client_id={App}&scope={Uri.EscapeDataString(Scopes)}&redirect_uri={Uri.EscapeDataString(back)}&state={state}&code_challenge_method=S256&code_challenge={Url64(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)))}");
            while (true)
            {
                using var guest = await door.AcceptTcpClientAsync(stop.Token); guest.ReceiveTimeout = 4000;
                using var s = guest.GetStream(); using var r = new StreamReader(s, Encoding.ASCII);
                string? line; try { line = await r.ReadLineAsync(stop.Token).AsTask().WaitAsync(TimeSpan.FromSeconds(4)); } catch (Exception ex) when (ex is TimeoutException or IOException) { continue; }
                var path = line?.Split(' ').ElementAtOrDefault(1) ?? ""; var q = System.Web.HttpUtility.ParseQueryString(path.Contains('?') ? path[(path.IndexOf('?') + 1)..] : "");
                var ours = path.StartsWith("/callback?") && q["state"] == state; var fine = ours && q["code"] != null;
                var page = $"<!doctype html><meta charset=utf-8><title>Winii</title><body style=\"font:600 1.4rem Segoe UI;display:grid;place-items:center;height:90vh;background:#e8f8fb;color:#12303c\">{(fine ? "Spotify is connected. You can go back to Winii." : "Spotify wasn't connected. You can close this page.")}";
                var body = Encoding.UTF8.GetBytes(page);
                await s.WriteAsync(Encoding.ASCII.GetBytes($"HTTP/1.1 {(ours ? "200 OK" : "404 Not Found")}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n"), stop.Token); await s.WriteAsync(body, stop.Token);
                if (!ours) continue; // the browser asking for an icon, or something that isn't Spotify
                if (!fine) throw new ArtSiteException(q["error"] == "access_denied" ? "You chose not to connect Spotify" : "Spotify couldn't sign you in");
                await Token(new() { ["grant_type"] = "authorization_code", ["code"] = q["code"]!, ["redirect_uri"] = back, ["client_id"] = App!, ["code_verifier"] = verifier }); return;
            }
        }
        catch (OperationCanceledException) { throw new ArtSiteException(stop == _signing ? "Signing in to Spotify took too long. Try again" : ""); }
        finally { door.Stop(); }
    }

    public void SignOut() { _signing?.Cancel(); _token = _me = null; Refresh = null; }

    async Task Token(Dictionary<string, string> ask)
    {
        using var res = await Ask(() => Web.PostAsync(Accounts + "/api/token", new FormUrlEncodedContent(ask)));
        var x = await Json(res);
        if (!res.IsSuccessStatusCode)
        {
            var why = x?["error"]?.ToString();
            if (why == "invalid_grant") { _token = null; Refresh = null; RefreshChanged?.Invoke(null); throw new ArtSiteException("Spotify needs you to sign in again"); }
            throw new ArtSiteException(why == "invalid_client" ? "Spotify doesn't know that Client ID. Check it and try again" : "Spotify couldn't sign you in. Try again");
        }
        _token = x!["access_token"]!.ToString(); _until = DateTime.UtcNow.AddSeconds((double?)x["expires_in"] - 90 ?? 3000);
        if (x["refresh_token"]?.ToString() is { Length: > 0 } next && next != Refresh) { Refresh = next; RefreshChanged?.Invoke(next); }
    }

    static async Task<HttpResponseMessage> Ask(Func<Task<HttpResponseMessage>> go)
    {
        try { return await go(); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { throw new ArtSiteException("Can't reach Spotify. Check your internet connection"); }
    }

    static async Task<JsonNode?> Json(HttpResponseMessage res) { var s = await res.Content.ReadAsStringAsync(); try { return s.TrimStart().StartsWith('{') || s.TrimStart().StartsWith('[') ? JsonNode.Parse(s) : null; } catch (JsonException) { return null; } }

    async Task<JsonNode?> Call(HttpMethod how, string path, object? body = null)
    {
        for (var tries = 0; ; tries++)
        {
            await _one.WaitAsync();
            try { if (_token == null || DateTime.UtcNow > _until) await Token(new() { ["grant_type"] = "refresh_token", ["refresh_token"] = Refresh ?? throw new ArtSiteException("Connect Spotify first"), ["client_id"] = App! }); }
            finally { _one.Release(); }
            using var res = await Ask(() =>
            {
                var m = new HttpRequestMessage(how, Api + path); m.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _token);
                if (body is string jpeg) { m.Content = new StringContent(jpeg); m.Content.Headers.ContentType = new("image/jpeg"); }
                else if (body != null) m.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
                else if (how != HttpMethod.Get) m.Content = new ByteArrayContent(Array.Empty<byte>());
                return Web.SendAsync(m);
            });
            if (res.IsSuccessStatusCode) return await Json(res);
            var why = (await Json(res))?["error"]; var reason = why?["reason"]?.ToString(); var words = why?["message"]?.ToString() ?? "";
            if (res.StatusCode == HttpStatusCode.Unauthorized && tries == 0) { _token = null; continue; }
            if (res.StatusCode == HttpStatusCode.TooManyRequests)
            {
                var wait = res.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(2);
                if (reason != "QUOTA_EXCEEDED" && wait.TotalSeconds <= 6 && tries < 3) { await Task.Delay(wait + TimeSpan.FromMilliseconds(200)); continue; }
                throw new ArtSiteException(wait.TotalMinutes >= 2 ? $"Spotify wants Winii to take a break. Try again in {Math.Ceiling(wait.TotalMinutes)} minutes" : "Spotify is busy. Try again in a minute");
            }
            throw new ArtSiteException(reason == "PREMIUM_REQUIRED" || words.Contains("premium", StringComparison.OrdinalIgnoreCase) ? "Spotify only allows that with Premium"
                : res.StatusCode switch
                {
                    HttpStatusCode.Unauthorized => "Spotify needs you to sign in again", HttpStatusCode.Forbidden => "Spotify didn't allow that", HttpStatusCode.NotFound => "Spotify doesn't share that one with other apps",
                    _ => "Spotify had a problem. Try again"
                });
        }
    }

    Task<JsonNode?> Get(string path) => Call(HttpMethod.Get, path);
    async Task<string> Me() => _me ??= (await Get("/me"))?["id"]?.ToString() ?? "";

    // ---------- reading ----------
    static string Ok(string id) => id.Length is > 0 and < 80 && id.All(char.IsAsciiLetterOrDigit) ? id : throw new ArtSiteException("That isn't on Spotify");
    static List<string> Uris(JsonNode? list) => (list as JsonArray ?? new()).Select(x => x!.ToString()).Where(x => x.StartsWith("spotify:") && !x.Contains(',') && x.Length < 300).ToList();
    static string? Pic(JsonNode? images, int wanted)
    {
        var all = (images as JsonArray ?? new()).Where(x => x?["url"]?.ToString().StartsWith("http") == true).ToList();
        return (all.Where(x => ((int?)x!["width"] ?? 640) >= wanted).OrderBy(x => (int?)x!["width"] ?? 640).FirstOrDefault() ?? all.FirstOrDefault())?["url"]?.ToString();
    }
    static object People(JsonNode? a) => (a as JsonArray ?? new()).Select(x => new { id = x?["id"]?.ToString(), name = x?["name"]?.ToString() }).ToList();
    static object? Song(JsonNode? x, string? added = null, JsonNode? album = null)
    {
        if (x?["uri"] == null) return null; var from = x["album"] ?? album;
        return new
        {
            uri = x["uri"]!.ToString(), id = x["id"]?.ToString(), name = x["name"]?.ToString() ?? "", artists = People(x["artists"] ?? x["show"]?["artists"]), album = from?["name"]?.ToString() ?? x["show"]?["name"]?.ToString() ?? "", albumId = from?["id"]?.ToString(),
            cover = Pic(from?["images"] ?? x["images"], 64), big = Pic(from?["images"] ?? x["images"], 200), ms = (long?)x["duration_ms"] ?? 0, added, local = (bool?)x["is_local"] == true, off = (bool?)x["is_playable"] == false, dirty = (bool?)x["explicit"] == true
        };
    }
    static object Album(JsonNode x) => new { id = x["id"]?.ToString(), uri = x["uri"]?.ToString(), name = x["name"]?.ToString(), cover = Pic(x["images"], 280), kind = x["album_type"]?.ToString(), year = x["release_date"]?.ToString() is { Length: >= 4 } d ? d[..4] : "", artists = People(x["artists"]), count = (int?)x["total_tracks"] };
    static object Artist(JsonNode x) => new { id = x["id"]?.ToString(), uri = x["uri"]?.ToString(), name = x["name"]?.ToString(), cover = Pic(x["images"], 160) };
    static object List(JsonNode x, string me) => new
    {
        id = x["id"]?.ToString(), uri = x["uri"]?.ToString(), name = x["name"]?.ToString(), owner = x["owner"]?["display_name"]?.ToString(), mine = x["owner"]?["id"]?.ToString() == me, shared = (bool?)x["collaborative"] == true, open = (bool?)x["public"] == true,
        text = WebUtility.HtmlDecode(x["description"]?.ToString() ?? ""), cover = Pic(x["images"], 280), count = (int?)(x["items"] ?? x["tracks"])?["total"], snapshot = x["snapshot_id"]?.ToString()
    };
    static IEnumerable<JsonNode> Items(JsonNode? page) => (page?["items"] as JsonArray ?? new()).Where(x => x != null)!;

    /// <summary>Runs one request from the page and returns what it should get back.</summary>
    public async Task<object?> Do(string op, JsonObject m, Func<string?> pickPicture)
    {
        string S(string k) => m[k]?.ToString() ?? ""; int N(string k) => (int?)m[k] ?? 0; bool B(string k) => (bool?)m[k] ?? false;
        switch (op)
        {
            case "playlists":
                {
                    var me = await Me(); var all = new List<object>(); var liked = Get("/me/tracks?limit=1");
                    for (var at = 0; at < 2000; at += 50) { var page = await Get($"/me/playlists?limit=50&offset={at}"); all.AddRange(Items(page).Select(x => List(x, me))); if (page?["next"] == null) break; }
                    return new { lists = all, liked = (int?)(await liked)?["total"] ?? 0 };
                }
            case "artists":
                {
                    var all = new List<object>(); var after = "";
                    for (var i = 0; i < 20; i++) { var page = (await Get("/me/following?type=artist&limit=50" + (after == "" ? "" : "&after=" + after)))?["artists"]; all.AddRange(Items(page).Select(Artist)); after = page?["cursors"]?["after"]?.ToString() ?? ""; if (after == "" || page?["next"] == null) break; }
                    return all;
                }
            case "songs":
                {
                    var liked = S("list") == "liked"; var page = await Get(liked ? $"/me/tracks?limit=50&offset={N("offset")}" : $"/playlists/{Ok(S("list"))}/items?limit=100&additional_types=track,episode&offset={N("offset")}");
                    // Every entry keeps its place, even ones Spotify no longer has, because moving songs goes by position
                    return new { total = (int?)page?["total"] ?? 0, step = liked ? 50 : 100, songs = (page?["items"] as JsonArray ?? new()).Select(x => Song(x?["item"] ?? x?["track"], x?["added_at"]?.ToString()) ?? new { uri = "", id = (string?)null, name = "No longer available", artists = Array.Empty<object>(), album = "", ms = 0L, off = true }).ToList() };
                }
            case "albums": { var page = await Get($"/artists/{Ok(S("artist"))}/albums?include_groups=album,single&limit=10&offset={N("offset")}"); return new { more = page?["next"] != null, albums = Items(page).Select(Album).ToList() }; }
            case "album":
                {
                    var x = await Get("/albums/" + Ok(S("album"))); var songs = Items(x?["tracks"]).Select(t => Song(t, null, x)).ToList();
                    for (var at = 50; at < ((int?)x?["total_tracks"] ?? 0) && at < 500; at += 50) songs.AddRange(Items(await Get($"/albums/{Ok(S("album"))}/tracks?limit=50&offset={at}")).Select(t => Song(t, null, x)));
                    return new { album = Album(x!), songs };
                }
            case "search":
                {
                    var more = N("offset") > 0; var x = await Get($"/search?q={Uri.EscapeDataString(S("text"))}&type={(more ? "track" : "track,album,artist")}&limit=10&offset={N("offset")}");
                    return new { songs = Items(x?["tracks"]).Select(t => Song(t)).ToList(), more = x?["tracks"]?["next"] != null, albums = Items(x?["albums"]).Select(Album).ToList(), artists = Items(x?["artists"]).Select(Artist).ToList() };
                }
            case "liked": { var u = Uris(m["uris"]); var got = new List<bool>(); foreach (var some in u.Chunk(40)) got.AddRange((await Get("/me/library/contains?uris=" + Uri.EscapeDataString(string.Join(",", some))) as JsonArray ?? new()).Select(x => (bool)x!)); return got; }

            // ---------- changing ----------
            case "like": foreach (var some in Uris(m["uris"]).Chunk(40)) await Call(B("on") ? HttpMethod.Put : HttpMethod.Delete, "/me/library?uris=" + Uri.EscapeDataString(string.Join(",", some))); return true;
            case "create":
                {
                    var x = await Call(HttpMethod.Post, "/me/playlists", new { name = Name(S("name")), description = S("text").Trim(), @public = B("open") }); var id = x?["id"]?.ToString() ?? throw new ArtSiteException("Spotify had a problem. Try again");
                    if (Uris(m["uris"]) is { Count: > 0 } first) await Add(id, first); return List(x, await Me());
                }
            case "edit": await Call(HttpMethod.Put, "/playlists/" + Ok(S("list")), S("text").Trim() == "" ? new { name = Name(S("name")), @public = B("open") } : new { name = Name(S("name")), @public = B("open"), description = S("text").Trim() }); return true;
            case "picture": { if (pickPicture() is not { } file) return null; await Call(HttpMethod.Put, $"/playlists/{Ok(S("list"))}/images", Jpeg(file)); return true; }
            case "delete": await Call(HttpMethod.Delete, "/me/library?uris=" + Uri.EscapeDataString("spotify:playlist:" + Ok(S("list")))); return true;
            case "add": await Add(Ok(S("list")), Uris(m["uris"])); return true;
            case "cut":
                {
                    var id = Ok(S("list")); foreach (var some in Uris(m["uris"]).Distinct().Chunk(100)) await Call(HttpMethod.Delete, $"/playlists/{id}/items", new { items = some.Select(uri => new { uri }) });
                    // Spotify removes every copy of a song at once, so copies that weren't chosen go back where they were
                    foreach (var x in m["keep"] as JsonArray ?? new()) await Call(HttpMethod.Post, $"/playlists/{id}/items", new { uris = new[] { x!["uri"]!.ToString() }, position = (int)x["at"]! });
                    return true;
                }
            case "move":
                {
                    // Moves the chosen places to just before "to". Spotify moves one unbroken run at a time, so this follows along on a list of its own
                    var id = Ok(S("list")); var chosen = (m["from"] as JsonArray ?? new()).Select(x => (int)x!).Order().ToList(); var to = N("to"); var order = Enumerable.Range(0, N("total")).ToList(); if (chosen.Count == 0 || chosen[^1] >= order.Count) return true;
                    var goal = to; while (goal < order.Count && chosen.Contains(goal)) goal++; var anchor = goal < order.Count ? goal : -1; // the first song after the drop that stays put
                    for (var i = 0; i < chosen.Count;)
                    {
                        var n = 1; while (i + n < chosen.Count && chosen[i + n] == chosen[i] + n) n++;
                        var start = order.IndexOf(chosen[i]); var before = anchor < 0 ? order.Count : order.IndexOf(anchor);
                        if (before != start && before != start + n)
                        {
                            await Call(HttpMethod.Put, $"/playlists/{id}/items", new { range_start = start, insert_before = before, range_length = n });
                            var run = order.GetRange(start, n); order.RemoveRange(start, n); order.InsertRange(before > start ? before - n : before, run);
                        }
                        i += n;
                    }
                    return true;
                }

            // ---------- playing ----------
            case "queue": { var at = await Device(S("device")); foreach (var uri in Uris(m["uris"]).Take(50)) await Call(HttpMethod.Post, $"/me/player/queue?uri={Uri.EscapeDataString(uri)}&device_id={at}"); return true; }
            case "devices": return ((await Get("/me/player/devices"))?["devices"] as JsonArray ?? new()).Where(d => d?["id"] != null && (bool?)d["is_restricted"] != true).Select(d => DeviceOf(d!)).ToList();
            case "transfer": await Call(HttpMethod.Put, "/me/player", new { device_ids = new[] { S("device") == "here" ? Uri.UnescapeDataString(await Device()) : S("device") }, play = B("play") }); return true;
            case "state":
                {
                    // What's playing on whichever device is active, for when that isn't this PC
                    var x = await Get("/me/player"); if (x?["item"] is not { } song || x["device"]?["id"] == null) return null; var off = x["actions"]?["disallows"]; var from = song["album"] ?? song["show"];
                    return new
                    {
                        title = song["name"]?.ToString(), artist = string.Join(", ", (song["artists"] as JsonArray ?? new()).Select(a => a?["name"]?.ToString())) is { Length: > 0 } who ? who : from?["name"]?.ToString() ?? "", album = from?["name"]?.ToString() ?? "", playing = (bool?)x["is_playing"] == true,
                        at = ((double?)x["progress_ms"] ?? 0) / 1000, length = ((double?)song["duration_ms"] ?? 0) / 1000, next = (bool?)off?["skipping_next"] != true, previous = (bool?)off?["skipping_prev"] != true, cover = Pic(from?["images"], 200),
                        shuffle = (bool?)x["shuffle_state"] == true, loop = x["repeat_state"]?.ToString() switch { "track" => "song", "context" => "list", _ => "off" }, device = DeviceOf(x["device"]!)
                    };
                }
            case "remote":
                {
                    var what = S("what"); if (what == "seek") goto case "seek"; if (what is "shuffle" or "loop") goto case "mode";
                    await Call(what is "next" or "previous" ? HttpMethod.Post : HttpMethod.Put, "/me/player/" + what switch { "next" => "next", "previous" => "previous", "pause" => "pause", _ => "play" }); return true;
                }
            case "seek": await Call(HttpMethod.Put, "/me/player/seek?position_ms=" + Math.Max(0, (long)((double?)m["at"] * 1000 ?? 0))); return true;
            case "mode": await Call(HttpMethod.Put, S("what") == "loop" ? $"/me/player/repeat?state={S("to") switch { "song" => "track", "list" => "context", _ => "off" }}" : $"/me/player/shuffle?state={(S("to") == "on" ? "true" : "false")}"); return true;
            case "play":
                {
                    var at = await Device(S("device")); if (m["shuffle"] != null) await Call(HttpMethod.Put, $"/me/player/shuffle?state={(B("shuffle") ? "true" : "false")}&device_id={at}");
                    object what = S("context") is { Length: > 0 } where ? m["position"] != null ? new { context_uri = where, offset = new { position = N("position") } } : new { context_uri = where } : new { uris = Uris(m["uris"]).Take(300) };
                    await Call(HttpMethod.Put, "/me/player/play?device_id=" + at, what); return true;
                }
            default: throw new ArtSiteException("Winii doesn't know how to do that");
        }
    }

    static bool Here(JsonNode d) => d["type"]?.ToString() == "Computer" && d["name"]?.ToString().Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase) == true;
    static object DeviceOf(JsonNode d) => new { id = d["id"]?.ToString(), name = d["name"]?.ToString(), kind = d["type"]?.ToString(), active = (bool?)d["is_active"] == true, here = Here(d) };

    static string Name(string s) => s.Trim() is { Length: > 0 } n ? n : throw new ArtSiteException("Give the playlist a name first");
    async Task Add(string list, List<string> uris) { foreach (var some in uris.Chunk(100)) await Call(HttpMethod.Post, $"/playlists/{list}/items", new { uris = some }); }

    /// <summary>Spotify takes square-ish JPEGs up to 256 KB, already encoded as text.</summary>
    static string Jpeg(string file)
    {
        BitmapSource pic; try { var b = new BitmapImage(); b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.UriSource = new Uri(file); b.EndInit(); pic = b; } catch (Exception ex) when (ex is NotSupportedException or IOException or FileFormatException) { throw new ArtSiteException("That picture couldn't be opened"); }
        int side = Math.Min(pic.PixelWidth, pic.PixelHeight); pic = new CroppedBitmap(pic, new System.Windows.Int32Rect((pic.PixelWidth - side) / 2, (pic.PixelHeight - side) / 2, side, side));
        if (side > 640) pic = new TransformedBitmap(pic, new ScaleTransform(640.0 / side, 640.0 / side));
        foreach (var quality in new[] { 90, 75, 55, 35 })
        {
            var e = new JpegBitmapEncoder { QualityLevel = quality }; e.Frames.Add(BitmapFrame.Create(pic)); using var m = new MemoryStream(); e.Save(m);
            if (Convert.ToBase64String(m.ToArray()) is { Length: < 250_000 } text) return text;
        }
        throw new ArtSiteException("That picture is too big for Spotify");
    }

    /// <summary>Whether Spotify is shuffling, and what it loops (off, list or song).</summary>
    public async Task<(bool? Shuffle, string? Loop)> Modes() { var x = await Get("/me/player"); return ((bool?)x?["shuffle_state"], x?["repeat_state"]?.ToString() switch { null => null, "track" => "song", "context" => "list", _ => "off" }); }

    // ---------- the Spotify app ----------
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
    async Task<string?> Find()
    {
        var all = ((await Get("/me/player/devices"))?["devices"] as JsonArray ?? new()).Where(d => d?["type"]?.ToString() == "Computer" && (bool?)d["is_restricted"] != true && d["id"] != null).ToList();
        return (all.FirstOrDefault(d => d!["name"]?.ToString().Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase) == true) ?? all.FirstOrDefault())?["id"]?.ToString();
    }

    /// <summary>The Spotify app on this PC, started quietly if it isn't running yet.</summary>
    async Task<string> Device(string other = "")
    {
        if (other != "") return Uri.EscapeDataString(other); // the user chose somewhere else to play
        if (await Find() is { } ready) return Uri.EscapeDataString(ready); if (_test) throw new ArtSiteException("Open the Spotify app, then try again");
        var started = Process.GetProcessesByName("Spotify").Length == 0;
        if (started)
        {
            var exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Spotify", "Spotify.exe");
            try { Process.Start(File.Exists(exe) ? new ProcessStartInfo(exe, "--minimized") { UseShellExecute = true } : new ProcessStartInfo("spotify:") { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception) { throw new ArtSiteException("Install the Spotify app first"); }
        }
        var hidden = !started;
        for (var i = 0; i < 40; i++)
        {
            await Task.Delay(500);
            if (!hidden && Process.GetProcessesByName("Spotify").Select(p => p.MainWindowHandle).FirstOrDefault(h => h != IntPtr.Zero) is var w && w != IntPtr.Zero) { ShowWindow(w, 7); hidden = true; Front?.Invoke(); } // minimized, without taking over
            if (i > 3 && i % 3 == 0 && await Find() is { } id) return Uri.EscapeDataString(id);
        }
        throw new ArtSiteException("Spotify didn't answer. Open the Spotify app, then try again");
    }
}
