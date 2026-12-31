using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

/// <summary>Lyrics for the song that's playing, from LRCLIB, a free and open lyrics database. Only looked up while the user has lyrics turned on.</summary>
public static class Lyrics
{
    static readonly HttpClient Web = new() { Timeout = TimeSpan.FromSeconds(15) }; static readonly string Site = "https://lrclib.net/api";
    static readonly Dictionary<string, object> Seen = new();

    static Lyrics()
    {
        Web.DefaultRequestHeaders.UserAgent.ParseAdd("Winii/1.0");
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_LYRICS_URL") is { } test) Site = test;
#endif
    }

    /// <summary>Lines with the second each one starts, or plain text when nobody has timed it, or a note about why there's nothing.</summary>
    public static async Task<object> Find(string title, string artist, string album, double length)
    {
        var key = $"{title}\n{artist}\n{length:0}"; if (Seen.TryGetValue(key, out var known)) return known;
        static string Q(string s) => Uri.EscapeDataString(s);
        try
        {
            var x = await Get($"/get?track_name={Q(title)}&artist_name={Q(artist)}&album_name={Q(album)}&duration={length.ToString("0", CultureInfo.InvariantCulture)}");
            if (x?["syncedLyrics"] == null && (bool?)x?["instrumental"] != true)
            {
                // Not that exact version, so look for the same song at nearly the same length. Extras like "- Remastered" get in the way
                var simple = Regex.Replace(title, @"\s+(-\s.*|[\(\[].*[\)\]])$", ""); var first = artist.Split(',', ';')[0].Trim();
                var close = (await Get($"/search?track_name={Q(simple)}&artist_name={Q(first)}") as JsonArray ?? new()).Where(y => length <= 0 || Math.Abs(((double?)y?["duration"] ?? -99) - length) <= 4).OrderBy(y => y!["syncedLyrics"] == null).ThenBy(y => Math.Abs((double)y!["duration"]! - length)).FirstOrDefault();
                if (close != null && (x == null || close["syncedLyrics"] != null)) x = close;
            }
            var lines = Lines(x?["syncedLyrics"]?.ToString()); var plain = x?["plainLyrics"]?.ToString();
            object found = lines.Count > 1 ? new { lines } : (bool?)x?["instrumental"] == true ? new { none = "This one is instrumental" } : !string.IsNullOrWhiteSpace(plain) ? new { plain } : new { none = "No lyrics found for this song" };
            if (Seen.Count > 200) Seen.Clear(); return Seen[key] = found;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { return new { none = "Couldn't reach the lyrics site" }; }
    }

    static async Task<JsonNode?> Get(string path)
    {
        using var res = await Web.GetAsync(Site + path); if (res.StatusCode == HttpStatusCode.NotFound) return null; res.EnsureSuccessStatusCode(); return JsonNode.Parse(await res.Content.ReadAsStringAsync());
    }

    static List<object> Lines(string? timed)
    {
        var all = new List<(double At, string Text)>();
        foreach (var line in (timed ?? "").Split('\n'))
        {
            var marks = Regex.Matches(line, @"\[(\d+):(\d+(?:\.\d+)?)\]"); if (marks.Count == 0) continue; var text = Regex.Replace(line, @"\[[^\]]*\]|<\d+:[^>]*>", "").Trim();
            foreach (Match m in marks) all.Add((int.Parse(m.Groups[1].Value) * 60 + double.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture), text));
        }
        return all.OrderBy(x => x.At).Select(x => (object)new { at = x.At, text = x.Text }).ToList();
    }
}
