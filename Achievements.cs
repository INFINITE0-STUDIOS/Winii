using System.IO;
using System.Text;

namespace Winii;

/// <summary>When is in milliseconds, or 0 if it isn't earned (or the time isn't known).</summary>
public record Achievement(string Id, string Name, string Text, string Icon, bool Earned, long When, bool Secret);

/// <summary>Reads the achievements Steam keeps on this PC. The list and the user's progress are separate files.</summary>
public static class SteamAchievements
{
    static readonly Dictionary<string, (DateTime Stamp, List<Achievement> List)> Cache = new();

    public static List<Achievement> Read(string gameId)
    {
        var app = gameId["steam:".Length..];
        if (SteamHours.Folder() is not { } steam || SteamHours.UserId() is not { } user) return new();
        var stats = Path.Combine(steam, "appcache", "stats");
        string schema = Path.Combine(stats, $"UserGameStatsSchema_{app}.bin"), mine = Path.Combine(stats, $"UserGameStats_{user}_{app}.bin");
        if (!File.Exists(schema) || !File.Exists(mine)) return new();
        var stamp = File.GetLastWriteTimeUtc(mine);
        lock (Cache)
        {
            if (Cache.TryGetValue(app, out var known) && known.Stamp == stamp) return known.List;
            try
            {
                var list = Parse(app, Root(schema), Root(mine));
                Cache[app] = (stamp, list);
                return list;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException or ArgumentException) { return known.List ?? new(); } // Steam is writing it
        }
    }

    static List<Achievement> Parse(string app, Dictionary<string, object> schema, Dictionary<string, object> mine)
    {
        var list = new List<Achievement>();
        foreach (var (stat, value) in Sub(schema, "stats"))
        {
            if (value is not Dictionary<string, object> s) continue;
            var progress = Sub(mine, stat);
            var bitsDone = progress.GetValueOrDefault("data") is int d ? d : 0;
            var times = Sub(progress, "AchievementTimes");
            foreach (var (bit, b) in Sub(s, "bits"))
            {
                if (b is not Dictionary<string, object> a || !int.TryParse(bit, out var n)) continue;
                var show = Sub(a, "display");
                var earned = ((bitsDone >> n) & 1) == 1;
                var icon = (earned ? null : show.GetValueOrDefault("icon_gray") as string) ?? show.GetValueOrDefault("icon") as string;
                var id = a.GetValueOrDefault("name") as string ?? $"{stat}.{bit}";
                list.Add(new Achievement(id, Words(show, "name") is { Length: > 0 } name ? name : id, Words(show, "desc"),
                    string.IsNullOrEmpty(icon) ? "" : $"https://shared.steamstatic.com/community_assets/images/apps/{app}/{Uri.EscapeDataString(icon)}",
                    earned, earned && times.GetValueOrDefault(bit) is int t ? t * 1000L : 0, show.GetValueOrDefault("hidden")?.ToString() == "1"));
            }
        }
        return list;
    }

    /// <summary>Text is either plain or one entry per language.</summary>
    static string Words(Dictionary<string, object> d, string key) => d.GetValueOrDefault(key) switch
    {
        string s => s,
        Dictionary<string, object> langs => langs.GetValueOrDefault("english") as string ?? "",
        _ => ""
    };

    static Dictionary<string, object> Sub(Dictionary<string, object> d, string key) => d.GetValueOrDefault(key) as Dictionary<string, object> ?? new();

    // Steam's binary key/value format: a type byte, a name, then the value. Type 8 closes a group.
    static Dictionary<string, object> Root(string file)
    {
        var data = File.ReadAllBytes(file); var i = 0;
        return Group(data, ref i, 0).Values.OfType<Dictionary<string, object>>().FirstOrDefault() ?? new();
    }

    static Dictionary<string, object> Group(byte[] b, ref int i, int depth)
    {
        if (depth > 32) throw new InvalidDataException();
        var d = new Dictionary<string, object>();
        while (i < b.Length)
        {
            var type = b[i++]; if (type == 8) break;
            var key = Text(b, ref i);
            switch (type)
            {
                case 0: d[key] = Group(b, ref i, depth + 1); break;
                case 1: d[key] = Text(b, ref i); break;
                case 2 or 3 or 4 or 6: d[key] = BitConverter.ToInt32(b, i); i += 4; break;
                case 7 or 10: d[key] = BitConverter.ToInt64(b, i); i += 8; break;
                default: throw new InvalidDataException();
            }
        }
        return d;
    }

    static string Text(byte[] b, ref int i)
    {
        var end = Array.IndexOf(b, (byte)0, i); if (end < 0) throw new InvalidDataException();
        var s = Encoding.UTF8.GetString(b, i, end - i); i = end + 1; return s;
    }
}
