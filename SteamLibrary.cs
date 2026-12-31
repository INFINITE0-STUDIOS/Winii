using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

public record OwnedGame(string Id, string Name, int Minutes);

/// <summary>The games a Steam account owns, from Steam's own service with the user's key. The last answer is kept for when it's offline.</summary>
public class SteamLibrary
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };
    static readonly string Saved = Path.Combine(Store.Dir, "steam-owned.json");
#if DEBUG
    static readonly string Base = Environment.GetEnvironmentVariable("WINII_STEAM_URL") ?? "https://api.steampowered.com/";
#else
    const string Base = "https://api.steampowered.com/";
#endif
    public string? Key { get; set; }
    public List<OwnedGame> Games { get; private set; } = new();

    public SteamLibrary() { try { if (File.Exists(Saved)) Games = JsonSerializer.Deserialize<List<OwnedGame>>(File.ReadAllText(Saved)) ?? new(); } catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException) { } }

    /// <summary>Asks Steam again. Returns true when the list changed.</summary>
    public async Task<bool> Refresh(string key)
    {
        if (!uint.TryParse(SteamHours.UserId(), out var account)) throw new ArtSiteException("Sign in to Steam on this PC first");
        var steamId = 76561197960265728UL + account; // Steam's long form of the same account number
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{Base}IPlayerService/GetOwnedGames/v1/?key={Uri.EscapeDataString(key)}&steamid={steamId}&include_appinfo=1&format=json");
        req.Headers.UserAgent.ParseAdd("Winii/1.0");
        JsonNode? answer;
        try
        {
            using var res = await Http.SendAsync(req);
            if (res.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) throw new ArtSiteException("Steam didn't accept that key");
            if (!res.IsSuccessStatusCode) throw new ArtSiteException($"Steam had a problem ({(int)res.StatusCode})");
            answer = JsonNode.Parse(await res.Content.ReadAsStringAsync())?["response"];
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { throw new ArtSiteException("Steam can't be reached right now"); }
        if (answer?["games"] is not JsonArray list) throw new ArtSiteException("Steam didn't share any games. Make sure the key is from the account you're signed in to");
        var now = list.Select(g => new OwnedGame(g!["appid"]!.ToString(), g["name"]?.ToString() ?? "", (int?)g["playtime_forever"] ?? 0)).Where(g => g.Name != "").OrderBy(g => g.Id).ToList();
        var changed = !now.SequenceEqual(Games); Games = now;
        if (changed) try { File.WriteAllText(Saved, JsonSerializer.Serialize(now)); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } // only for when it's offline
        return changed;
    }

    public void Forget() { Key = null; Games = new(); File.Delete(Saved); }
}

public record Download(string Id, string Name, int Percent, string State, long Done, long Total);

/// <summary>Watches what Steam and Epic are downloading, from the files they keep about each game.</summary>
public static class Downloads
{
    /// <summary>Everything still coming, the active one first, plus which games are fully installed.</summary>
    public static (List<Download> Queue, HashSet<string> Installed) Read()
    {
        var queue = new List<(int Order, Download D)>(); var installed = new HashSet<string>();
        foreach (var root in Scanner.SteamRoots())
        {
            var apps = Path.Combine(root, "steamapps"); if (!Directory.Exists(apps)) continue;
            foreach (var acf in Scanner.Manifests(apps))
            {
                if (Scanner.Manifest(acf) is not { } text) continue;
                string V(string k) => Regex.Match(text, $"\"{k}\"\\s+\"([^\"]*)\"").Groups[1].Value;
                long N(string k) => long.TryParse(V(k), out var n) ? n : 0;
                string id = "steam:" + V("appid"); long flags = N("StateFlags"), done = N("BytesDownloaded"), total = N("BytesToDownload");
                installed.Add((flags & 4) != 0 ? id : "partial:" + id);
                if ((flags & 2) != 0 || (V("TargetBuildID") is not ("" or "0") && V("TargetBuildID") != V("buildid"))) installed.Add("update:" + id); // so a change here is noticed
                if (V("appid") == "228980" || flags == 4) continue;
                bool paused = (flags & 512) != 0, running = (flags & (256 | 1024 | 1048576 | 2097152)) != 0 && !paused;
                if (!running && !(total > 0 && done < total)) continue; // an update that isn't due yet
                var percent = total > 0 ? (int)Math.Clamp(done * 100 / total, 0, 100) : 0;
                queue.Add((running ? 0 : paused ? 2 : 1, new Download(id, V("name"), percent, running ? (flags & 2097152) != 0 || (total > 0 && done >= total) ? "installing" : "downloading" : paused ? "paused" : "waiting", done, total)));
            }
        }
        foreach (var (id, name, incomplete) in Scanner.EpicItems())
            if (incomplete) queue.Add((0, new Download(id, name, -1, "downloading", 0, 0))); else installed.Add(id);
        foreach (var package in XboxGames.Names()) installed.Add("package:" + package);
        foreach (var program in PcApps.Names()) installed.Add("program:" + program);
        return (queue.OrderBy(q => q.Order).ThenBy(q => q.D.Name).Select(q => q.D).ToList(), installed);
    }
}
