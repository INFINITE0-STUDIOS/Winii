using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

public record ArtItem(string Url, string Thumb, int Width, int Height);
public class ArtSiteException(string message, bool stop = true) : Exception(message) { public bool Stop => stop; }

/// <summary>Finds box art and logos on SteamGridDB (API v2), using the user's own key.</summary>
public class ArtSite
{
    const string Square = "1024x1024,512x512", Tall = "600x900,660x930,342x482";
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = 30_000_000 };
#if DEBUG
    static readonly string? TestUrl = Environment.GetEnvironmentVariable("WINII_ART_URL"); // lets tests use a stand-in site
#else
    const string? TestUrl = null;
#endif
    static readonly string Base = TestUrl ?? "https://www.steamgriddb.com/api/v2/";

    readonly Dictionary<string, (string Path, string Name)?> _matches = new();
    public string? Key { get; set; }

    /// <summary>Asks for something small to see whether a key works.</summary>
    public async Task Check(string key) => await Get("search/autocomplete/portal", key);

    /// <summary>Where a game's art lives on the site. Strict only accepts a name that clearly matches.</summary>
    public async Task<(string Path, string Name)?> Match(Game g, bool strict)
    {
        if (g.Id.StartsWith("steam:")) return ("steam/" + g.Id[6..], g.Name);
        if (_matches.TryGetValue(g.Id + strict + g.Name, out var known)) return known;
        var found = await Get("search/autocomplete/" + Uri.EscapeDataString(g.Name));
        (string, string)? best = null; var top = strict ? 0.6 : -1;
        foreach (var x in found)
        {
            var name = x!["name"]!.ToString(); var score = Alike(g.Name, name);
            if (score > top || (score == top && best == null)) { top = score; best = ("game/" + x["id"], name); }
        }
        return _matches[g.Id + strict + g.Name] = best;
    }

    public async Task<List<ArtItem>> BoxArt(string path) =>
        Items(await Get($"grids/{path}?dimensions={Square}")).Concat(Items(await Get($"grids/{path}?dimensions={Tall}"))).ToList();

    /// <summary>The top box art that has the game's title on it: square if there is one, otherwise tall.</summary>
    public async Task<ArtItem?> TitledBox(string path)
    {
        const string titled = "&styles=alternate,blurred,white_logo,material";
        return Items(await Get($"grids/{path}?dimensions={Square}{titled}")).FirstOrDefault()
            ?? Items(await Get($"grids/{path}?dimensions={Tall}{titled}")).FirstOrDefault();
    }

    public async Task<ArtItem?> UntitledBox(string path) => Items(await Get($"grids/{path}?dimensions={Square}&styles=no_logo")).FirstOrDefault();

    public async Task<List<ArtItem>> Logos(string path) => Items(await Get("logos/" + path));

    public async Task<List<ArtItem>> Banners(string path) => Items(await Get("heroes/" + path));

    static List<ArtItem> Items(JsonArray a) => a.Select(x => new ArtItem(x!["url"]!.ToString(), (x["thumb"] ?? x["url"])!.ToString(), (int?)x["width"] ?? 0, (int?)x["height"] ?? 0))
        .Where(x => Trusted(x.Url) && Trusted(x.Thumb)).ToList();

    static bool Trusted(string url) => Uri.TryCreate(url, UriKind.Absolute, out var u)
        && (TestUrl != null || (u.Scheme == "https" && (u.Host == "steamgriddb.com" || u.Host.EndsWith(".steamgriddb.com"))));

    /// <summary>Downloads a picture into a folder and returns the new file.</summary>
    public async Task<string> Download(string url, string folder)
    {
        if (!Trusted(url)) throw new ArtSiteException("That picture isn't from SteamGridDB");
        byte[] data;
        try { data = await Http.GetByteArrayAsync(url); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { throw new ArtSiteException("The picture couldn't be downloaded"); }
        var ext = data is [0x89, 0x50, ..] ? ".png" : data is [0xFF, 0xD8, ..] ? ".jpg"
            : data.Length > 12 && Encoding.ASCII.GetString(data, 8, 4) == "WEBP" ? ".webp" : throw new ArtSiteException("That file isn't a picture Winii can use", false);
        Directory.CreateDirectory(folder);
        var file = Path.Combine(folder, Guid.NewGuid().ToString("N") + ext);
        await File.WriteAllBytesAsync(file, data);
        return file;
    }

    async Task<JsonArray> Get(string path, string? key = null)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, Base + path);
        req.Headers.UserAgent.ParseAdd("Winii/1.0"); // always say who is asking: without this their site skips checking the key
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key ?? Key);
        HttpResponseMessage res; string text;
        try { res = await Http.SendAsync(req); text = await res.Content.ReadAsStringAsync(); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { throw new ArtSiteException("SteamGridDB can't be reached right now"); }
        using (res)
        {
            if (res.StatusCode == HttpStatusCode.NotFound) return new(); // the site doesn't have this game
            if (res.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) throw new ArtSiteException("SteamGridDB didn't accept your key");
            if (res.StatusCode == HttpStatusCode.TooManyRequests) throw new ArtSiteException("SteamGridDB is asking Winii to slow down. Try again in a few minutes");
            if (!res.IsSuccessStatusCode) throw new ArtSiteException($"SteamGridDB had a problem ({(int)res.StatusCode})");
            try { return JsonNode.Parse(text)?["data"] as JsonArray ?? new(); }
            catch (System.Text.Json.JsonException) { throw new ArtSiteException("SteamGridDB sent something Winii couldn't read"); }
        }
    }

    /// <summary>How alike two names are, from 0 to 1, by the words they share.</summary>
    public static double Alike(string a, string b)
    {
        static HashSet<string> Words(string s) => Regex.Matches(s.ToLowerInvariant().Replace("'", "").Replace("’", ""), @"[\p{L}\p{N}]+").Select(m => m.Value).Where(w => w is not ("the" or "a" or "of" or "and")).ToHashSet();
        HashSet<string> x = Words(a), y = Words(b);
        return x.Count + y.Count == 0 ? 0 : (double)x.Intersect(y).Count() / x.Union(y).Count();
    }

    // The key is encrypted for this Windows account before it is saved.
    public static string Lock(string key) => Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(key), null, DataProtectionScope.CurrentUser));
    public static string? Unlock(string? saved)
    {
        try { return string.IsNullOrEmpty(saved) ? null : Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(saved), null, DataProtectionScope.CurrentUser)); }
        catch (Exception ex) when (ex is CryptographicException or FormatException) { return null; } // saved on another PC or account
    }
}
