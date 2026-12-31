using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Winii;

/// <summary>Finds emulator games on RetroAchievements and reads the user's progress, using their own username and web API key.</summary>
public class RetroSite
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(30) };
    static readonly string CacheDir = Path.Combine(Store.Dir, "retro");
#if DEBUG
    static readonly string? TestUrl = Environment.GetEnvironmentVariable("WINII_RETRO_URL");
#else
    const string? TestUrl = null;
#endif
    static readonly string Base = TestUrl ?? "https://retroachievements.org/API/";

    readonly Dictionary<string, int> _ids = new(); // game file -> number on the site, 0 when it isn't there
    public string? User { get; set; }
    public string? Key { get; set; }
    public bool Connected => User != null && Key != null;

    public async Task Check(string user, string key)
    {
        if (await Get("API_GetUserProfile.php", $"u={Uri.EscapeDataString(user)}", key) is not JsonObject o || o["User"] == null)
            throw new ArtSiteException("RetroAchievements doesn't know that username");
    }

    public async Task<List<Achievement>> Read(Game g)
    {
        if (!Connected || g.Rom == null) return new();
        if (!_ids.TryGetValue(g.Rom + g.Name, out var id)) _ids[g.Rom + g.Name] = id = await Find(g);
        if (id == 0) return new();
        var game = await Get("API_GetGameInfoAndUserProgress.php", $"g={id}&u={Uri.EscapeDataString(User!)}");
        var list = new List<(int Order, Achievement A)>();
        if (game?["Achievements"] is JsonObject all) // an empty set comes back as [] instead
            foreach (var (key, a) in all)
            {
                var date = (a!["DateEarned"] ?? a["DateEarnedHardcore"])?.ToString(); var earned = !string.IsNullOrEmpty(date);
                var when = DateTimeOffset.TryParse(date, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var t) ? t.ToUnixTimeMilliseconds() : 0;
                _ = int.TryParse(a["DisplayOrder"]?.ToString(), out var order);
                list.Add((order, new Achievement(key, a["Title"]?.ToString() ?? "", a["Description"]?.ToString() ?? "",
                    $"https://media.retroachievements.org/Badge/{Uri.EscapeDataString(a["BadgeName"]?.ToString() ?? "")}{(earned ? "" : "_lock")}.png", earned, when, false)));
            }
        return list.OrderBy(x => x.Order).Select(x => x.A).ToList();
    }

    /// <summary>Looks for the exact file first, by its fingerprint, then for a game with the same name.</summary>
    async Task<int> Find(Game g)
    {
        var (consoles, hash) = await Task.Run(() => { try { return Identify(g.Rom!, g.Source + " " + Path.GetFileName(g.Target)); } catch (Exception ex) when (ex is IOException or InvalidDataException or UnauthorizedAccessException) { return (Array.Empty<int>(), null); } });
        var byName = 0; var best = 0.8;
        foreach (var console in consoles)
            foreach (var x in await Games(console))
            {
                _ = int.TryParse(x?["ID"]?.ToString(), out var id);
                if (hash != null && x?["Hashes"] is JsonArray hashes && hashes.Any(h => string.Equals(h?.ToString(), hash, StringComparison.OrdinalIgnoreCase))) return id;
                // One entry can cover two versions: "Red Version | Blue Version"
                foreach (var title in (x?["Title"]?.ToString() ?? "").Split('|'))
                    if (ArtSite.Alike(title, g.Name) is var score && score > best) { best = score; byName = id; }
            }
        return byName;
    }

    /// <summary>A console's games with achievements. These lists rarely change, so they are kept for a week.</summary>
    async Task<JsonArray> Games(int console)
    {
        var file = Path.Combine(CacheDir, console + ".json");
        if (File.Exists(file) && DateTime.UtcNow - File.GetLastWriteTimeUtc(file) < TimeSpan.FromDays(7))
            try { if (JsonNode.Parse(await File.ReadAllTextAsync(file)) is JsonArray saved) return saved; } catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException) { }
        var list = await Get("API_GetGameList.php", $"i={console}&f=1&h=1") as JsonArray ?? new();
        if (list.Count > 0) try { Directory.CreateDirectory(CacheDir); await File.WriteAllTextAsync(file, list.ToJsonString()); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } // it's only asked for again next time
        return list;
    }

    async Task<JsonNode?> Get(string page, string query, string? key = null)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{Base}{page}?{query}&y={Uri.EscapeDataString(key ?? Key ?? "")}");
        req.Headers.UserAgent.ParseAdd("Winii/1.0");
        try
        {
            using var res = await Http.SendAsync(req); var text = await res.Content.ReadAsStringAsync();
            if (res.StatusCode == HttpStatusCode.NotFound) return null;
            if (res.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) throw new ArtSiteException("RetroAchievements didn't accept your key");
            if (res.StatusCode == HttpStatusCode.TooManyRequests) throw new ArtSiteException("RetroAchievements is asking Winii to slow down. Try again in a few minutes");
            if (!res.IsSuccessStatusCode) throw new ArtSiteException($"RetroAchievements had a problem ({(int)res.StatusCode})");
            return JsonNode.Parse(text);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { throw new ArtSiteException("RetroAchievements can't be reached right now"); }
        catch (JsonException) { throw new ArtSiteException("RetroAchievements sent something Winii couldn't read"); }
    }

    // ---------- which console a file is for, and its fingerprint (rules from RetroAchievements' rcheevos) ----------

    static readonly Dictionary<string, int> ByType = new()
    {
        [".gb"] = 4, [".gbc"] = 6, [".gba"] = 5, [".nds"] = 18, [".nes"] = 7, [".sfc"] = 3, [".smc"] = 3, [".n64"] = 2, [".z64"] = 2, [".v64"] = 2,
        [".md"] = 1, [".gen"] = 1, [".smd"] = 1, [".sms"] = 11, [".gg"] = 15, [".32x"] = 10
    };

    static (int[], string?) Identify(string rom, string system)
    {
        var ext = Path.GetExtension(rom).ToLowerInvariant();
        if (ext == ".zip")
        {
            using var zip = ZipFile.OpenRead(rom);
            var entry = zip.Entries.FirstOrDefault(e => ByType.ContainsKey(Path.GetExtension(e.Name).ToLowerInvariant()) && e.Length < 600_000_000);
            if (entry == null) return (Array.Empty<int>(), null);
            using var s = entry.Open(); using var m = new MemoryStream(); s.CopyTo(m);
            var inner = ByType[Path.GetExtension(entry.Name).ToLowerInvariant()];
            return (new[] { inner }, Fingerprint(inner, m));
        }
        if (ByType.TryGetValue(ext, out var console)) { using var f = File.OpenRead(rom); return (new[] { console }, Fingerprint(console, f)); }
        // Disc games: the emulator says which console. Their fingerprints need the disc unpacked, so these go by name.
        system = system.ToLowerInvariant(); bool Has(params string[] words) => words.Any(system.Contains);
        if (Has("playstation 3", "playstation 4", "vita", "rpcs3", "shadps4")) return (Array.Empty<int>(), null); // no achievements for these
        return (Has("pcsx2", "playstation 2", "ps2") ? new[] { 21 } : Has("ppsspp", "psp", "playstation portable") ? new[] { 41 }
            : Has("duckstation", "playstation", "ps1", "psx") ? new[] { 12 } : Has("dolphin", "gamecube") ? new[] { 16, 19 } : Array.Empty<int>(), null);
    }

    static string? Fingerprint(int console, Stream s)
    {
        if (console == 18) return NintendoDs(s);
        if (s.Length > 128_000_000) return null; // no cartridge for these is this big
        var b = new byte[s.Length]; s.Position = 0; s.ReadExactly(b);
        var skip = console == 7 && b.AsSpan().StartsWith("NES\x1a"u8) ? 16 : console == 3 && b.Length % 8192 == 512 ? 512 : 0;
        if (console == 2 && b.Length > 4)
        {
            // Nintendo 64 files come in three byte orders. The fingerprint uses the original one.
            if (b[0] == 0x37) for (var i = 0; i + 1 < b.Length; i += 2) (b[i], b[i + 1]) = (b[i + 1], b[i]);
            else if (b[0] == 0x40) for (var i = 0; i + 3 < b.Length; i += 4) Array.Reverse(b, i, 4);
        }
        return Convert.ToHexString(MD5.HashData(b.AsSpan(skip)));
    }

    static string? NintendoDs(Stream s)
    {
        var head = new byte[512]; long start = 0; s.Position = 0; if (s.ReadAtLeast(head, 512, false) < 512) return null;
        if (BitConverter.ToUInt32(head, 0) == 0xEA00002E && BitConverter.ToUInt32(head, 0xB0) == 0x00964644) { start = 512; s.Position = 512; if (s.ReadAtLeast(head, 512, false) < 512) return null; }
        uint At(int i) => BitConverter.ToUInt32(head, i);
        if ((long)At(0x2C) + At(0x3C) > 16 * 1024 * 1024) return null;
        using var md5 = IncrementalHash.CreateHash(HashAlgorithmName.MD5);
        md5.AppendData(head, 0, 0x160);
        foreach (var (where, size) in new[] { (At(0x20), At(0x2C)), (At(0x30), At(0x3C)), (At(0x68), 0xA00u) })
        {
            var part = new byte[size]; s.Position = start + where; s.ReadAtLeast(part, (int)size, false); md5.AppendData(part);
        }
        return Convert.ToHexString(md5.GetHashAndReset());
    }
}
