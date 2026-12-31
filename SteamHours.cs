using System.IO;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Winii;

/// <summary>Reads the total minutes played that Steam keeps on this PC for the signed-in account.</summary>
public static class SteamHours
{
    static string? _file; static DateTime _stamp;
    public static Dictionary<string, int> Minutes { get; private set; } = new();

    /// <summary>When Steam last ran each game, in milliseconds like Winii's own times.</summary>
    public static Dictionary<string, long> LastPlayed { get; private set; } = new();

    /// <summary>Rereads the file if Steam has changed it. Returns true when there is something new.</summary>
    public static bool Refresh()
    {
        try
        {
            var file = Find();
            if (file == null) return false;
            var stamp = File.GetLastWriteTimeUtc(file);
            if (file == _file && stamp == _stamp) return false;
            var text = File.ReadAllText(file);
            Minutes = Parse(text, "Playtime").ToDictionary(x => x.Key, x => (int)x.Value);
            LastPlayed = Parse(text, "LastPlayed").ToDictionary(x => x.Key, x => x.Value * 1000);
            (_file, _stamp) = (file, stamp);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return false; } // Steam is writing it; the next refresh will catch up
    }

    public static string? Folder() => Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) is string s ? Path.GetFullPath(s) : null;

    /// <summary>The account number of the signed-in (or last used) Steam user.</summary>
    public static string? UserId() => Find() is { } file ? Path.GetFileName(Path.GetDirectoryName(Path.GetDirectoryName(file))) : null;

    static string? Find()
    {
        if (Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) is not string steam) return null;
        var users = Path.Combine(Path.GetFullPath(steam), "userdata");
        if (!Directory.Exists(users)) return null;
        var active = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam\ActiveProcess", "ActiveUser", 0)?.ToString();
        var mine = Path.Combine(users, active ?? "0", "config", "localconfig.vdf");
        if (active != "0" && File.Exists(mine)) return mine;
        // Steam is closed: use the account that was used last.
        return Directory.EnumerateDirectories(users).Select(d => Path.Combine(d, "config", "localconfig.vdf"))
            .Where(File.Exists).OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
    }

    static Dictionary<string, long> Parse(string text, string wanted)
    {
        var result = new Dictionary<string, long>();
        var path = new List<string>(); string? key = null;
        foreach (Match m in Regex.Matches(text, "\"((?:[^\"\\\\]|\\\\.)*)\"|([{}])"))
        {
            if (m.Value == "{") { path.Add(key ?? ""); key = null; }
            else if (m.Value == "}") { if (path.Count > 0) path.RemoveAt(path.Count - 1); key = null; }
            else if (key == null) key = m.Groups[1].Value;
            else
            {
                // .../Steam/apps/<id>/Playtime and LastPlayed
                if (key == wanted && path.Count > 2 && path[^2].Equals("apps", StringComparison.OrdinalIgnoreCase)
                    && path[^3].Equals("Steam", StringComparison.OrdinalIgnoreCase) && int.TryParse(m.Groups[1].Value, out var number))
                    result["steam:" + path[^1]] = number;
                key = null;
            }
        }
        return result;
    }
}
