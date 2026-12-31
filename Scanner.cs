using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Winii;

public class Game
{
    public required string Id { get; init; }
    public required string Name { get; set; }
    public string? Original { get; set; }         // its own name, when the user renamed it
    public required string Source { get; init; }  // shown to the user
    public required string Group { get; init; }   // which tab it belongs to
    public required string Target { get; init; }  // file or launcher address
    public string? ArgTemplate { get; init; }
    public string? Rom { get; init; }
    public bool Installed { get; init; } = true;
    public int Minutes { get; init; }              // from Steam, for games that aren't installed
    public string[]? Folders { get; set; }        // where the game is installed, when a launcher starts it
    public bool NeedsUpdate { get; init; }
    public string? Remover { get; set; }          // a program's own uninstall command, and what it calls itself
    public string? RemoverName { get; set; }
    public bool PartOfWindows { get; set; }       // never offered for uninstalling
    public string? Package { get; set; }          // full package name, for Xbox and Microsoft Store games
    public Dictionary<string, string> Art { get; set; } = new();

    public ProcessStartInfo StartInfo()
    {
        if (Target.StartsWith("shell:")) { var app = new ProcessStartInfo("explorer.exe") { UseShellExecute = true }; app.ArgumentList.Add(Target); return app; } // Store apps have no program to start directly
        var info = new ProcessStartInfo(Target) { UseShellExecute = true };
        if (!Target.Contains("://")) info.WorkingDirectory = Path.GetDirectoryName(Target)!;
        // Split first and fill in {rom} after, so spaces in a path never break the command.
        foreach (Match m in Regex.Matches(ArgTemplate ?? "", "\"([^\"]*)\"|(\\S+)"))
            info.ArgumentList.Add((m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value).Fill(Rom));
        return info;
    }
}

public static class Scanner
{
    /// <summary>Puts a game's file, name or folder into one launch option.</summary>
    public static string Fill(this string option, string? rom) => rom == null ? option : Regex.Replace(option, @"\{(rom|name|folder|foldername)\}", m => m.Groups[1].Value switch
    {
        "rom" => rom, "name" => Path.GetFileNameWithoutExtension(rom), "folder" => Path.GetDirectoryName(rom)!, _ => Path.GetFileName(Path.GetDirectoryName(rom))!
    });

    public static List<Game> All(List<CustomGame> custom, List<EmuSystem> systems, List<OwnedGame> owned)
    {
        var all = new List<Game>();
        foreach (var source in new Func<IEnumerable<Game>>[] { Steam, Epic, Gog, XboxGames.All, () => Custom(custom) }.Concat(systems.Select(s => (Func<IEnumerable<Game>>)(() => Roms(s)))))
            try { all.AddRange(source()); } catch (Exception ex) { Debug.WriteLine(ex); } // one broken source mustn't hide the rest
        try { all.AddRange(NotInstalled(owned, all.Select(g => g.Id).ToHashSet()).ToList()); } catch (Exception ex) { Debug.WriteLine(ex); }
        // Apps last, without the ones already listed as games
        var games = all.Select(g => g.Name).ToHashSet(StringComparer.CurrentCultureIgnoreCase);
        try { all.AddRange(PcApps.All().Where(a => !games.Contains(a.Name))); } catch (Exception ex) { Debug.WriteLine(ex); }
        return all.OrderBy(g => g.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    /// <summary>Every drive folder Steam installs games in.</summary>
    public static HashSet<string> SteamRoots()
    {
        var roots = new HashSet<string>(StringComparer.OrdinalIgnoreCase); if (SteamHours.Folder() is not { } steam) return roots;
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_STEAM_ROOT") is { } test) roots.Add(test); // a pretend library for tests
#endif
        roots.Add(steam); var vdf = Path.Combine(steam, "steamapps", "libraryfolders.vdf");
        if (File.Exists(vdf)) foreach (Match m in Regex.Matches(Manifest(vdf) ?? "", "\"path\"\\s+\"([^\"]+)\"")) roots.Add(m.Groups[1].Value.Replace(@"\\", @"\"));
        return roots;
    }

    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> Manifests_ = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>One of the files Steam keeps about its games. Steam rewrites them again and again while it downloads, so when one is caught halfway, what it said before is used.</summary>
    public static string? Manifest(string file)
    {
        try
        {
            using var s = new StreamReader(new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)); var text = s.ReadToEnd();
            if (text.TrimEnd('\0', ' ', '\r', '\n', '\t').EndsWith('}')) return Manifests_[file] = text;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        return Manifests_.GetValueOrDefault(file);
    }

    /// <summary>The files Steam keeps about the games in one folder. None if its drive was just unplugged.</summary>
    public static string[] Manifests(string apps) { try { return Directory.GetFiles(apps, "appmanifest_*.acf"); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return Array.Empty<string>(); } }

    /// <summary>Games the user owns that aren't on this PC. Their target installs them.</summary>
    public static IEnumerable<Game> NotInstalled(IEnumerable<OwnedGame> steam, HashSet<string> installed)
    {
        var folder = SteamHours.Folder();
        foreach (var o in steam)
        {
            if (installed.Contains("steam:" + o.Id)) continue;
            var art = folder == null ? new() : SteamArt(folder, o.Id);
            if (!art.ContainsKey("cover") && !art.ContainsKey("header")) art["cover"] = $"https://shared.steamstatic.com/store_item_assets/steam/apps/{o.Id}/library_600x900.jpg";
            yield return new Game { Id = "steam:" + o.Id, Name = o.Name, Source = "Steam", Group = "steam", Target = "steam://install/" + o.Id, Installed = false, Minutes = o.Minutes, Art = art };
        }
        foreach (var g in EpicOwned()) if (!installed.Contains(g.Id)) yield return g;
    }

    /// <summary>The Epic launcher keeps a list of everything in the user's Epic library.</summary>
    static List<Game> EpicOwned()
    {
        var list = new List<Game>(); var file = Path.Combine(EpicDir, @"Catalog\catcache.bin");
        if (!File.Exists(file)) return list;
        try
        {
            foreach (var x in JsonNode.Parse(Convert.FromBase64String(File.ReadAllText(file))) as JsonArray ?? new())
            {
                var kinds = (x?["categories"] as JsonArray ?? new()).Select(c => c?["path"]?.ToString() ?? "").ToList();
                var app = (x?["releaseInfo"] as JsonArray ?? new()).FirstOrDefault(r => (r?["platform"] as JsonArray ?? new()).Any(p => p?.ToString() == "Windows"))?["appId"]?.ToString();
                if (app == null || !kinds.Contains("games") || kinds.Any(k => k.StartsWith("addons"))) continue;
                var pic = (x!["keyImages"] as JsonArray ?? new()).FirstOrDefault(k => k?["type"]?.ToString() == "DieselGameBoxTall")?["url"]?.ToString();
                list.Add(new Game { Id = "epic:" + app, Name = x["title"]?.ToString() ?? app, Source = "Epic Games", Group = "epic", Target = EpicLibrary, Installed = false, Art = pic?.StartsWith("https://") == true ? new() { ["cover"] = pic } : new() });
            }
        }
        catch (Exception ex) when (ex is FormatException or System.Text.Json.JsonException or IOException) { }
        return list;
    }

    public const string EpicLibrary = "com.epicgames.launcher://store/library";
    static readonly string EpicDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Epic\EpicGamesLauncher\Data");

    /// <summary>Each Epic game with files on this PC, and whether it is still downloading.</summary>
    public static IEnumerable<(string Id, string Name, bool Incomplete)> EpicItems()
    {
        var dir = Path.Combine(EpicDir, "Manifests"); if (!Directory.Exists(dir)) yield break;
        foreach (var f in Directory.EnumerateFiles(dir, "*.item", SearchOption.AllDirectories))
        {
            JsonNode? j; try { j = JsonNode.Parse(File.ReadAllText(f)); } catch (Exception ex) when (ex is IOException or System.Text.Json.JsonException) { continue; }
            if (j?["AppCategories"] is not JsonArray c || !c.Any(x => x?.ToString() == "games") || j["AppName"]?.ToString() is not { Length: > 0 } app) continue;
            yield return ("epic:" + app, j["DisplayName"]?.ToString() ?? app, j["bIsIncompleteInstall"]?.ToString() == "true" || Path.GetFileName(Path.GetDirectoryName(f)) == "Pending");
        }
    }

    static IEnumerable<Game> Steam()
    {
        if (SteamHours.Folder() is not { } steam) yield break;
        foreach (var root in SteamRoots())
        {
            var apps = Path.Combine(root, "steamapps");
            if (!Directory.Exists(apps)) continue;
            foreach (var acf in Manifests(apps))
            {
                if (Manifest(acf) is not { } text) continue;
                string V(string k) => Regex.Match(text, $"\"{k}\"\\s+\"([^\"]*)\"").Groups[1].Value;
                string id = V("appid"), name = V("name");
                _ = int.TryParse(V("StateFlags"), out var flags);
                if (id is "" or "228980" || name == "") continue;
                if (Regex.IsMatch(name, "^(Proton |Steam Linux Runtime)")) continue;
                if ((flags & 4) == 0) // still downloading for the first time
                {
                    yield return new Game { Id = "steam:" + id, Name = name, Source = "Steam", Group = "steam", Target = "steam://install/" + id, Installed = false, Art = SteamArt(steam, id) };
                    continue;
                }
                yield return new Game
                {
                    Id = "steam:" + id, Name = name, Source = "Steam", Group = "steam",
                    // Steam marks a game with 2 when it needs an update, or names a newer build than the one installed
                    NeedsUpdate = (flags & 2) != 0 || (V("TargetBuildID") is not ("" or "0") && V("TargetBuildID") != V("buildid")),
                    Target = "steam://rungameid/" + id, Art = SteamArt(steam, id)
                };
            }
        }
    }

    static Dictionary<string, string> SteamArt(string steam, string id)
    {
        var art = new Dictionary<string, string>();
        var dir = Path.Combine(steam, "appcache", "librarycache", id);
        if (!Directory.Exists(dir)) return art;
        string[] files; try { files = Directory.GetFiles(dir, "*", SearchOption.AllDirectories); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return art; }
        foreach (var f in files)
        {
            var kind = Path.GetFileName(f).ToLowerInvariant() switch
            {
                "library_hero.jpg" => "hero", "logo.png" => "logo",
                "library_600x900.jpg" or "library_capsule.jpg" => "cover",
                "header.jpg" or "library_header.jpg" => "header", _ => null
            };
            if (kind != null) art[kind] = f;
        }
        return art;
    }

    static IEnumerable<Game> Epic()
    {
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Epic\EpicGamesLauncher\Data\Manifests");
        if (!Directory.Exists(dir)) yield break;
        foreach (var f in Directory.EnumerateFiles(dir, "*.item"))
        {
            JsonNode? j;
            try { j = JsonNode.Parse(File.ReadAllText(f)); } catch { continue; }
            string V(string k) => j?[k]?.ToString() ?? "";
            var isGame = j?["AppCategories"] is JsonArray c && c.Any(x => x?.ToString() == "games");
            if (!isGame || V("bIsIncompleteInstall") == "true" || V("AppName") == "") continue;
            var app = Uri.EscapeDataString($"{V("CatalogNamespace")}:{V("CatalogItemId")}:{V("AppName")}");
            var game = new Game
            {
                Id = "epic:" + V("AppName"), Name = V("DisplayName"), Source = "Epic Games", Group = "epic", Folders = V("InstallLocation") == "" ? null : new[] { Path.GetFullPath(V("InstallLocation")) },
                Target = $"com.epicgames.launcher://apps/{app}?action=launch&silent=true"
            };
            // Full path also turns / into \, which the icon lookup needs
            if (V("InstallLocation") != "" && V("LaunchExecutable") != "" && Path.GetFullPath(Path.Combine(V("InstallLocation"), V("LaunchExecutable"))) is var exe && File.Exists(exe)) game.Art["icon"] = exe;
            yield return game;
        }
    }

    static IEnumerable<Game> Gog()
    {
        using var root = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\GOG.com\Games");
        if (root == null) yield break;
        foreach (var id in root.GetSubKeyNames())
        {
            using var k = root.OpenSubKey(id);
            string V(string n) => k?.GetValue(n)?.ToString() ?? "";
            if (V("dependsOn") != "" || !File.Exists(V("exe"))) continue; // add-ons, or no longer installed
            yield return new Game { Id = "gog:" + id, Name = V("gameName"), Source = "GOG", Group = "pc", Target = V("exe"), Art = new() { ["icon"] = V("exe") } };
        }
    }

    static IEnumerable<Game> Custom(List<CustomGame> games) => games.Select(c => new Game
    {
        Id = c.Id, Name = c.Name, Source = "PC", Group = "pc", Target = c.Path,
        Art = File.Exists(c.Path) ? new() { ["icon"] = c.Path } : new()
    });

    /// <summary>Unpacked PlayStation and Xbox games all have the same file name. Their title is in PARAM.SFO, or else it's the folder's name.</summary>
    static string TitleOf(string file, string top)
    {
        var dir = Path.GetDirectoryName(file)!;
        foreach (var info in new[] { Path.Combine(dir, "sce_sys", "param.sfo"), Path.Combine(Path.GetDirectoryName(dir) ?? dir, "PARAM.SFO") })
            try { if (File.Exists(info) && Sfo(File.ReadAllBytes(info), "TITLE") is { Length: > 0 } title) return title; }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException) { }
        while (Path.GetFileName(dir).ToUpperInvariant() is "USRDIR" or "PS3_GAME" && !dir.Equals(top, StringComparison.OrdinalIgnoreCase)) dir = Path.GetDirectoryName(dir)!;
        return Path.GetFileName(dir) is { Length: > 0 } name ? name : Path.GetFileNameWithoutExtension(file);
    }

    static string? Sfo(byte[] b, string wanted)
    {
        if (b.Length < 20 || b[1] != 'P' || b[2] != 'S' || b[3] != 'F') return null;
        int keys = BitConverter.ToInt32(b, 8), data = BitConverter.ToInt32(b, 12), count = BitConverter.ToInt32(b, 16);
        for (int i = 0, at = 20; i < count && at + 16 <= b.Length; i++, at += 16)
        {
            int k = keys + BitConverter.ToUInt16(b, at), end = Array.IndexOf(b, (byte)0, k); if (end < 0) return null;
            if (Encoding.UTF8.GetString(b, k, end - k) == wanted) return Regex.Replace(Encoding.UTF8.GetString(b, data + BitConverter.ToInt32(b, at + 12), BitConverter.ToInt32(b, at + 4)).Split('\0')[0], @"\s+", " ").Trim();
        }
        return null;
    }

    static readonly string[] ImageExts = { ".png", ".jpg", ".jpeg", ".webp" };

    public static string RomId(string system, string file) => $"rom:{system}:{Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(file.ToLowerInvariant())))[..12]}";

    static IEnumerable<Game> Roms(EmuSystem s)
    {
        if (!Directory.Exists(s.Folder)) yield break;
        var exts = s.Exts.Split(new[] { ',', ' ', ';' }, StringSplitOptions.RemoveEmptyEntries)
            .Select(x => x.TrimStart('*').TrimStart('.').ToLowerInvariant()).Select(x => x.Contains('.') ? x : "." + x).ToHashSet(); // "iso", or a whole file name like "eboot.bin"
        var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, MaxRecursionDepth = 6 };
        foreach (var f in Directory.EnumerateFiles(s.Folder, "*", opts))
        {
            var file = Path.GetFileName(f).ToLowerInvariant();
            if (!exts.Contains(Path.GetExtension(file)) && !exts.Contains(file)) continue;
            var raw = file is "eboot.bin" or "default.xex" or "default.xbe" ? TitleOf(f, s.Folder) : Path.GetFileNameWithoutExtension(f);
            // "Some Game (USA) [!]" -> "Some Game"
            var name = Regex.Replace(raw, @"\s*[\(\[][^\)\]]*[\)\]]", "").Trim();
            var game = new Game
            {
                Id = RomId(s.Id, f), Name = name == "" ? raw : name, Source = s.Name, Group = "sys:" + s.Id,
                Target = s.Exe, ArgTemplate = s.Args, Rom = f
            };
            // A picture with the same name, beside the game or in a covers/images folder.
            var dir = Path.GetDirectoryName(f)!;
            var cover = new[] { dir, Path.Combine(dir, "covers"), Path.Combine(dir, "images"), Path.Combine(s.Folder, "covers") }
                .SelectMany(d => ImageExts.Select(x => Path.Combine(d, raw + x))).FirstOrDefault(File.Exists);
            if (cover != null) game.Art["cover"] = cover;
            yield return game;
        }
    }
}
