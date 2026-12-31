using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

/// <summary>What Winii remembers about one emulator or PC version: the version it installed, and the last one it told the user about.</summary>
public class Kept { public string? Tag { get; set; } public string? Told { get; set; } public string? Repo { get; set; } }

/// <summary>An emulator, or a fan-made PC version of a game, that the user has.</summary>
public class Program_
{
    public required string Id { get; init; }          // its program file, or its app's id when Windows doesn't give a file
    public required string Name { get; init; }
    public required string Kind { get; init; }        // emulator or port
    public string? Exe { get; init; }
    public string? Repo { get; init; }                // its GitHub project
    public string? Page { get; set; }                 // where its newest version is
    public string? App { get; set; }                  // the same thing in the library: an installed app, or the game itself
    public string? Home { get; set; }                 // the folder Winii made for it
    public bool Installer { get; set; }               // it was set up by its own installer, so that has to update and remove it
    public List<string> Systems { get; } = new();     // consoles set up with it
    public string? Version { get; set; }
    public string? Latest { get; set; }
    public string? Tag { get; set; }
    public bool Update { get; set; }
    public bool Ended { get; set; }                   // its makers stopped
    public bool Checked { get; set; }
    public WinFile? File_ { get; set; }
    public int Percent { get; set; } = -1;            // while updating
}

/// <summary>Finds which emulators and PC versions need an update, and puts updates in place.</summary>
public static class Updates
{
    static readonly HttpClient Http = Make();
    static HttpClient Make() { var h = new HttpClient { Timeout = TimeSpan.FromMinutes(20) }; h.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (compatible; Winii/1.0)"); return h; }
    static readonly string Work = Path.Combine(Store.Dir, "updates");
    static string Api =>
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_GITHUB") ??
#endif
        "https://api.github.com";
    public static string Web =>
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_GITHUB") is { } fake ? fake + "/web" :
#endif
        "https://github.com";

    static readonly string[] Ended = { "Citra", "yuzu", "Ryujinx", "suyu", "Lime3DS" };
    static readonly (string Exe, string Name)[] Other = { ("visualboyadvance", "VBA-M"), ("cxbx", "Cxbx-Reloaded"), ("fbneo", "FinalBurn Neo"), ("nogba", "NO$GBA"), ("fsuae", "FS-UAE"), ("gopher2600", "Gopher2600") };
    public static string Bare(string s) => Regex.Replace(Regex.Replace(s.ToLowerInvariant(), @"\(.*", ""), @"[^a-z0-9]", "");

    /// <summary>Which emulator a program is, from the names of its file and folder.</summary>
    public static string? Which(string exe)
    {
        string file = Bare(Path.GetFileNameWithoutExtension(exe)), folder = Bare(Path.GetFileName(Path.GetDirectoryName(exe)) ?? "");
        var names = RetroShop.EmulatorNames.Concat(Ended).Select(n => (Key: Bare(n), Name: n)).Concat(Other.Select(o => (Key: o.Exe, o.Name))).ToList();
        var hit = names.Where(n => file.StartsWith(n.Key)).OrderByDescending(n => n.Key.Length).FirstOrDefault(); if (hit.Name == null) return null;
        return names.Where(n => n.Key.StartsWith(hit.Key) && folder.Contains(n.Key)).OrderByDescending(n => n.Key.Length).Select(n => n.Name).FirstOrDefault() ?? hit.Name; // AzaharPlus and Azahar have the same file name
    }

    static Dictionary<string, string>? _ports; // program name -> GitHub project
    static Dictionary<string, string> Ports()
    {
        if (_ports != null) return _ports;
        var all = new Dictionary<string, string>(); var repos = _repos = new();
        try
        {
            var text = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "ui", "ports.js")); text = text[text.IndexOf('{', text.IndexOf("const PORTS"))..].TrimEnd().TrimEnd(';');
            foreach (var g in JsonNode.Parse(text, null, new JsonDocumentOptions { AllowTrailingCommas = true })!.AsObject()) foreach (var p in g.Value!.AsObject()) { repos.Add(p.Value![1]!.ToString()); all.TryAdd(Bare(p.Value![1]!.ToString().Split('/')[1]), p.Value![1]!.ToString()); }
        }
        catch (Exception ex) when (ex is IOException or JsonException or ArgumentOutOfRangeException) { }
        // Ones whose program isn't called the same as their project
        foreach (var (exe, repo) in new[] { ("soh", "HarbourMasters/Shipwright"), ("starship", "HarbourMasters/Starship"), ("sm64coopdx", "coop-deluxe/sm64coopdx"), ("gk", "open-goal/jak-project"), ("sonic3air", "Eukaryot/sonic3air"), ("dk64recompiled", "Rainchus/Donkey-Kong-64-Recompiled") }) all.TryAdd(exe, repo);
        _repos ??= new(); return _ports = all;
    }
    static HashSet<string>? _repos;
    /// <summary>Whether a GitHub project is one of the PC versions in Winii's own list.</summary>
    public static bool IsPort(string repo) { Ports(); return _repos!.Contains(repo); }
    public static string? Port(string exe)
    {
        var file = Bare(Path.GetFileNameWithoutExtension(exe)); if (Ports().TryGetValue(file, out var repo)) return repo;
        return Regex.Replace(file, @"(win|windows|x64|x8664|release)+$", "") is { Length: > 3 } cut && Ports().TryGetValue(cut, out repo) ? repo : null;
    }

    /// <summary>The emulators and PC versions the user has.</summary>
    public static List<Program_> Find(List<EmuSystem> systems, List<Game> games, List<Added> added, Dictionary<string, Kept> kept)
    {
        var all = new List<Program_>(); foreach (var a in added.Where(a => File.Exists(a.Exe) && !all.Any(x => x.Exe!.Equals(a.Exe, StringComparison.OrdinalIgnoreCase))))
        {
            var p = Emulator(a.Exe.ToLowerInvariant(), a.Name, a.Exe, a.Name); all.Add(a.Repo == null || p.Repo != null ? p : new Program_ { Id = p.Id, Name = p.Name, Kind = p.Kind, Exe = p.Exe, Repo = a.Repo, Page = $"https://github.com/{a.Repo}/releases/latest" }); all[^1].Home = a.Home;
        }
        foreach (var s in systems.Where(s => File.Exists(s.Exe)))
        {
            var p = all.Find(x => x.Exe!.Equals(s.Exe, StringComparison.OrdinalIgnoreCase));
            if (p == null) { var name = Which(s.Exe); all.Add(p = Emulator(s.Exe.ToLowerInvariant(), name ?? Path.GetFileNameWithoutExtension(s.Exe), s.Exe, name)); }
            p.Systems.Add(s.Name);
        }
        foreach (var g in games.Where(g => g.Installed && g.Group is "apps" or "steam" && g.Installed))
        {
            var called = g.Original ?? g.Name; if (RetroShop.EmulatorNames.FirstOrDefault(n => Regex.IsMatch(called, "^" + Regex.Escape(n) + @"( v?\d[\d.]*)?( \(?(x64|64.bit|qt)\)?)?$", RegexOptions.IgnoreCase)) is not { } name) continue;
            if (all.Find(x => x.Kind == "emulator" && x.Name == name && (g.Group == "apps")) is { } same && PcApps.InstallFolder(g.RemoverName) is { } home && same.Exe!.StartsWith(home, StringComparison.OrdinalIgnoreCase)) { same.App = g.Id; same.Installer = true; continue; } // already there from its console
            var path = g.Id.StartsWith("app:") && Path.IsPathRooted(g.Id[4..]) && File.Exists(g.Id[4..]) ? g.Id[4..] : null;
            var app = Emulator(g.Id, name, path, name); app.App = g.Id; app.Installer = true; if (g.Group == "steam") { app.Update = g.NeedsUpdate; app.Checked = true; app.Page = null; } all.Add(app);
        }
        foreach (var g in games.Where(g => g.Id.StartsWith("pc:") && g.Target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(g.Target)))
            if ((kept.GetValueOrDefault(g.Target.ToLowerInvariant())?.Repo ?? Port(g.Target)) is { } repo) all.Add(new Program_ { Id = g.Target.ToLowerInvariant(), Name = g.Name, Kind = "port", Exe = g.Target, Repo = repo, App = g.Id, Page = $"https://github.com/{repo}/releases/latest" });
        return all;
    }
    static Program_ Emulator(string id, string name, string? exe, string? known)
    {
        var at = known == null ? null : RetroShop.HomeOf(known);
        return new Program_ { Id = id, Name = name, Kind = "emulator", Exe = exe, Repo = at?.StartsWith("http") == false ? at : null, Page = at == null ? null : at.StartsWith("http") ? at : $"https://github.com/{at}/releases/latest", Ended = known != null && Ended.Contains(known) };
    }

    // ---------- is there a newer one? ----------
    static readonly Dictionary<string, (DateTime At, JsonNode Release)> Seen = new();

    public static async Task Check(Program_ p, Kept? kept, bool again)
    {
        p.Version = Own(p, kept);
        if (p.Ended || p.App?.StartsWith("steam:") == true) return;
        if (p.Repo == null) { if (p.Page != null && await RetroShop.VersionOf(p.Name) is { } v) { p.Latest = v; p.Checked = true; p.Update = Nums(p.Version) is { Length: > 1 } have && Nums(v) is { Length: > 1 } next && Less(have, next); p.Tag = v; } return; }
        if (await Release(p.Repo, again) is not { } r) return;
        p.Tag = r["tag_name"]?.ToString() ?? ""; p.Latest = RetroShop.Number(p.Tag) ?? p.Tag; p.Checked = true; p.Page = $"https://github.com/{p.Repo}/releases/latest"; p.File_ = p.Installer ? null : Pick(r, p.Exe!);
        if (kept?.Tag != null) { p.Update = kept.Tag != p.Tag; return; }
        if (Nums(p.Version) is { Length: > 1 } mine && Nums(p.Latest) is { Length: > 1 } newest) { p.Update = Less(mine, newest); return; }
        if (p.Exe == null || !DateTime.TryParse(r["published_at"]?.ToString(), null, System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out var out_)) return;
        // Many programs don't say which version they are, so their age decides. One made a day or two before it was published is that same version.
        var made = File.GetLastWriteTimeUtc(p.Exe); if (File.GetCreationTimeUtc(p.Exe) is var put && put > made) made = put;
        p.Update = made < out_.AddDays(-3);
        if (!p.Update && p.Version == null) p.Version = p.Latest;
    }

    static string? Own(Program_ p, Kept? kept)
    {
        if (kept?.Tag != null) return RetroShop.Number(kept.Tag) ?? kept.Tag; if (p.Exe == null) return null;
        try { return FileVersionInfo.GetVersionInfo(p.Exe).ProductVersion is { } v && Regex.Match(v, @"\d+(\.\d+)+") is { Success: true } m && m.Value is not ("1.0.0.0" or "0.0.0.0" or "1.0.0" or "0.0.0") ? m.Value : null; } catch (IOException) { return null; }
    }
    static int[]? Nums(string? v) => v == null || !Regex.IsMatch(v, @"^\d{1,8}(\.\d{1,8})*$") ? null : v.Split('.').Select(int.Parse).ToArray();
    static bool Less(int[] a, int[] b) { for (var i = 0; i < Math.Max(a.Length, b.Length); i++) { int x = a.ElementAtOrDefault(i), y = b.ElementAtOrDefault(i); if (x != y) return x < y; } return false; }

    static async Task<JsonNode?> Release(string repo, bool again)
    {
        lock (Seen) if (!again && Seen.TryGetValue(repo, out var s) && DateTime.UtcNow - s.At < TimeSpan.FromHours(3)) return s.Release;
        if ((await Ask(repo, "releases/latest", "releases?per_page=1")).FirstOrDefault() is not { } r) return null; // some only ever publish test versions, which "latest" leaves out
        lock (Seen) Seen[repo] = (DateTime.UtcNow, r); return r;
    }
    /// <summary>A project's newest version first, then the ones before it, for when the newest has nothing for Windows.</summary>
    public static async Task<List<JsonNode>> Releases(string repo)
    {
        var first = await Release(repo, true); var all = first == null ? new List<JsonNode>() : new() { first }; if (first != null && Installs.Pick(Files(first)) != null) return all;
        all.AddRange((await Ask(repo, "releases?per_page=12")).Where(r => r["draft"]?.ToString() != "true")); return all;
    }
    public static IEnumerable<WinFile> Files(JsonNode release) => (release["assets"] as JsonArray ?? new()).Select(a => new WinFile(a!["browser_download_url"]?.ToString() ?? "", a["name"]?.ToString() ?? "", (long?)a["size"] ?? 0, a["digest"]?.ToString(), release["tag_name"]?.ToString() ?? "")).Where(f => f.Url.StartsWith(Web + "/") || Api != "https://api.github.com");

    static async Task<List<JsonNode>> Ask(string repo, params string[] asks)
    {
        foreach (var ask in asks)
            try
            {
                using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(20)); using var res = await Http.GetAsync($"{Api}/repos/{repo}/{ask}", stop.Token);
                if (res.StatusCode == System.Net.HttpStatusCode.NotFound) continue; if (!res.IsSuccessStatusCode) return await FromPage(repo);
                var got = JsonNode.Parse(await res.Content.ReadAsStringAsync()); return got is JsonArray a ? a.OfType<JsonNode>().ToList() : got == null ? new() : new() { got };
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { return new(); }
        return new();
    }
    /// <summary>GitHub only answers 60 questions an hour, so after that the newest version is read from its ordinary page.</summary>
    static async Task<List<JsonNode>> FromPage(string repo)
    {
        if (await RetroShop.LatestTag(repo) is not { } tag) return new();
        try
        {
            using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(20)); var page = await Http.GetStringAsync($"{Web}/{repo}/releases/expanded_assets/{Uri.EscapeDataString(tag)}", stop.Token); var files = new JsonArray();
            foreach (var row in page.Split("<li ").Skip(1)) if (Regex.Match(row, @"href=""(/[^""]+/releases/download/[^""]+/([^/""]+))""") is { Success: true } m)
                files.Add(new JsonObject { ["browser_download_url"] = Web + System.Net.WebUtility.HtmlDecode(m.Groups[1].Value), ["name"] = Uri.UnescapeDataString(m.Groups[2].Value), ["size"] = 0L, ["digest"] = Regex.Match(row, "sha256:[0-9a-f]{64}") is { Success: true } d ? d.Value : null });
            return new() { new JsonObject { ["tag_name"] = tag, ["published_at"] = Regex.Match(page, @"datetime=""([^""]+)""") is { Success: true } w ? w.Groups[1].Value : null, ["assets"] = files } };
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return new(); }
    }

    /// <summary>The download for an ordinary Windows PC. Null if it's an installer or it isn't clear which one is right.</summary>
    static WinFile? Pick(JsonNode release, string exe) => Installs.Pick(Files(release), Path.GetFileName(Path.GetDirectoryName(exe))?.ToLowerInvariant() ?? "") is { } f && !Installs.IsSetup(f.Name) ? f : null;

    // ---------- putting an update in place ----------
    /// <summary>Files that hold the user's own settings and saves. An update never replaces one that's already there.</summary>
    static bool Mine(string name) => Regex.IsMatch(name, @"\.(ini|cfg|toml|conf|config|sav|srm|dsv|mcr|mcd|mc|eep|fla|sra|state|sts|bin\.bak)$|^(portable\.txt|profiles?\.json|settings\.json|config\.json)$", RegexOptions.IgnoreCase);

    public static async Task Install(Program_ p, Action<int> at)
    {
        if (p.File_ is not { } file || p.Exe == null || Installs.IsSetup(file.Name)) throw new Exception("This one has to be updated from its own page");
        var folder = Path.GetDirectoryName(p.Exe)!; if (Running(folder) is { } open) throw new Exception($"Close {open} first, then try again");
        var tmp = Path.Combine(Work, Guid.NewGuid().ToString("N")[..8]); var old = Path.Combine(tmp, "old"); var made = new List<string>(); var moved = new List<string>();
        try
        {
            Directory.CreateDirectory(tmp); var pack = Path.Combine(tmp, "pack" + Path.GetExtension(file.Name).ToLowerInvariant());
            await Installs.Get(file, pack, at);
            await Task.Run(() =>
            {
                var fresh = Path.Combine(tmp, "new"); if (!pack.EndsWith(".exe") || Path.GetFileName(p.Exe).StartsWith("mame", StringComparison.OrdinalIgnoreCase)) Installs.Unpack(pack, fresh); else { Directory.CreateDirectory(fresh); File.Copy(pack, Path.Combine(fresh, Path.GetFileName(p.Exe))); }
                var exe = Directory.EnumerateFiles(fresh, Path.GetFileName(p.Exe), SearchOption.AllDirectories).OrderBy(f => f.Length).FirstOrDefault() ?? throw new Exception("The new version is laid out differently, so it has to be updated from its own page");
                var root = Path.GetDirectoryName(exe)!; at(94); if (Running(folder) is { } now) throw new Exception($"Close {now} first, then try again");
                // Old files move out before the new ones go in, so anything that goes wrong can be put back
                foreach (var f in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories))
                {
                    var rel = Path.GetRelativePath(root, f); var to = Path.Combine(folder, rel); if (File.Exists(to)) { if (Mine(Path.GetFileName(rel))) continue; var keep = Path.Combine(old, rel); Directory.CreateDirectory(Path.GetDirectoryName(keep)!); File.Move(to, keep); moved.Add(rel); }
                    Directory.CreateDirectory(Path.GetDirectoryName(to)!); made.Add(to); File.Copy(f, to);
                }
                File.SetCreationTimeUtc(p.Exe, DateTime.UtcNow);
            });
            at(100);
        }
        catch (Exception ex)
        {
            foreach (var f in made) try { File.Delete(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            var lost = 0; foreach (var rel in moved) try { File.Move(Path.Combine(old, rel), Path.Combine(folder, rel), true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { lost++; }
            if (lost > 0) { made.Clear(); throw new Exception($"The update didn't work, and {lost} old files are still in {old}"); }
            moved.Clear(); throw ex is HttpRequestException or TaskCanceledException ? new Exception("The download didn't work. Try again later") : ex is UnauthorizedAccessException ? new Exception("Windows won't let Winii change that folder, so update it from its own page") : ex;
        }
        finally { if (!Directory.Exists(old) || moved.Count == 0 || made.Count > 0 && File.Exists(p.Exe)) try { Directory.Delete(tmp, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
    }

    public static string? Running(string folder)
    {
        foreach (var p in Process.GetProcesses()) using (p) try { if (p.MainModule?.FileName.StartsWith(folder + "\\", StringComparison.OrdinalIgnoreCase) == true) return p.ProcessName; } catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException) { }
        return null;
    }

    // ---------- removing ----------
    /// <summary>The folder that goes when an emulator without an uninstaller is removed. Throws, saying why, when that folder holds more than the emulator.</summary>
    public static string FolderToRemove(Program_ p, IEnumerable<string> others)
    {
        var folder = Path.GetFullPath(p.Home != null && Directory.Exists(p.Home) ? p.Home : Path.GetDirectoryName(p.Exe)!).TrimEnd('\\'); if (Path.GetPathRoot(folder) is not { } root || root.StartsWith(@"\\") || new DriveInfo(root).DriveType != DriveType.Fixed) throw new Exception("That drive has no Recycle Bin, so delete it yourself");
        bool Holds(string x) => (Path.GetFullPath(x).TrimEnd('\\') + "\\").StartsWith(folder + "\\", StringComparison.OrdinalIgnoreCase);
        Func<Environment.SpecialFolder, string> F = Environment.GetFolderPath; var special = new[] { F(Environment.SpecialFolder.UserProfile), F(Environment.SpecialFolder.Desktop), F(Environment.SpecialFolder.MyDocuments), F(Environment.SpecialFolder.MyMusic), F(Environment.SpecialFolder.MyPictures), F(Environment.SpecialFolder.MyVideos), F(Environment.SpecialFolder.ProgramFiles), F(Environment.SpecialFolder.ProgramFilesX86), F(Environment.SpecialFolder.Windows), F(Environment.SpecialFolder.LocalApplicationData), F(Environment.SpecialFolder.ApplicationData), F(Environment.SpecialFolder.System), Path.Combine(F(Environment.SpecialFolder.UserProfile), "Downloads"), AppContext.BaseDirectory };
        if (folder.Length < 4 || special.Where(s => s != "").Any(Holds) || others.Any(Holds)) throw new Exception($"{p.Name}'s folder has other things in it, so delete {p.Name} yourself");
        // A folder full of unrelated programs isn't this emulator's own
        if (p.Home == null && Directory.EnumerateFiles(folder, "*.exe").Count(f => !Bare(Path.GetFileName(f)).Contains(Bare(p.Name)[..Math.Min(4, Bare(p.Name).Length)])) > 3) throw new Exception($"{p.Name}'s folder has other programs in it, so delete {p.Name} yourself");
        return folder;
    }
    public static void Remove(Program_ p, string folder)
    {
        if (Running(folder) is { } open) throw new Exception($"Close {open} first, then try again");
        Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory(folder, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
    }
}
