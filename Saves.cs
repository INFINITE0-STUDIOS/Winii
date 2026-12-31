using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Winii;

/// <summary>
/// Copies a game's save files somewhere safe after it closes. Many emulators keep every game's saves in one place, so a game's
/// files are the ones that changed while it was running, together with the files right beside them.
/// </summary>
public static class Saves
{
    public class Kept { public string From { get; set; } = ""; public string At { get; set; } = ""; public string Hash { get; set; } = ""; }
    public class Copy { public string Game { get; set; } = ""; public string Name { get; set; } = ""; public long When { get; set; } public bool Undo { get; set; } public List<Kept> Files { get; set; } = new(); }

    /// <summary>A place saves can be. How: all (everything in it), guess (only what looks like a save) or stem (only files named like the game).</summary>
    public record Root(string Dir, string How, string Stem = "");

    const int Keep = 10; const long Big = 128L << 20;
    static readonly Regex Ext = new(@"\.(sav|save|srm|dsv|eep|sra|fla|flash|mcr|mcd|mc|ps2|vmu|gci|sa1|sa2|sg|nv|brm|bkr|bcr)$", RegexOptions.IgnoreCase), Place = new(@"save(?!state)|^(sram|battery|memcards?|nvram|vmu|ux0|title)$", RegexOptions.IgnoreCase),
        Never = new(@"\.(log|tmp|bak|exe|dll|pdb|lock|part|ini|toml|cfg|png|jpg|bmp|state\d*|sts|ss\d|savestate|ml\d)$|^(log|imgui)", RegexOptions.IgnoreCase), Skip = new(@"cache|shader|^logs?$|screenshot|savestate|^states?$|crash|dump|texture", RegexOptions.IgnoreCase);
    static string Folder(Environment.SpecialFolder f) => Environment.GetFolderPath(f);

    /// <summary>Where this game's saves can be.</summary>
    public static List<Root> Roots(Game g, EmuSystem? sys)
    {
        string roam = Folder(Environment.SpecialFolder.ApplicationData), local = Folder(Environment.SpecialFolder.LocalApplicationData), docs = Folder(Environment.SpecialFolder.MyDocuments), home = Folder(Environment.SpecialFolder.UserProfile);
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_HOME") is { } fake) (roam, local, docs, home) = (fake + @"\Roaming", fake + @"\Local", fake + @"\Documents", fake);
#endif
        var all = new List<Root>(); void All(params string[] dirs) => all.AddRange(dirs.Select(d => new Root(d, "all")));
        if (sys != null && g.Rom != null)
        {
            string e = Path.GetDirectoryName(sys.Exe)!, stem = Path.GetFileNameWithoutExtension(g.Rom); all.Add(new(Path.GetDirectoryName(g.Rom)!, "stem", stem)); var name = Updates.Bare(Updates.Which(sys.Exe) ?? Path.GetFileNameWithoutExtension(sys.Exe));
            switch (name)
            {
                case "citra" or "azahar" or "lime3ds" or "azaharplus": foreach (var d in new[] { e + @"\user", roam + @"\Citra", roam + @"\Azahar", roam + @"\Lime3DS", roam + @"\AzaharPlus" }) All(d + @"\sdmc", d + @"\nand\data"); break;
                case "dolphin": foreach (var d in new[] { e + @"\User", roam + @"\Dolphin Emulator", docs + @"\Dolphin Emulator" }) All(d + @"\GC", d + @"\Wii\title"); break;
                case "pcsx2": All(e + @"\memcards", docs + @"\PCSX2\memcards"); break;
                case "duckstation": All(e + @"\memcards", docs + @"\DuckStation\memcards", local + @"\DuckStation\memcards"); break;
                case "ppsspp": All(e + @"\memstick\PSP\SAVEDATA", docs + @"\PPSSPP\PSP\SAVEDATA"); break;
                case "rpcs3": All(e + @"\dev_hdd0\home", e + @"\portable\dev_hdd0\home"); break;
                case "cemu": All(e + @"\mlc01\usr\save", e + @"\portable\mlc01\usr\save", roam + @"\Cemu\mlc01\usr\save"); break;
                case "xeniacanary" or "xenia": All(e + @"\content", docs + @"\Xenia\content"); break;
                case "vita3k": All(roam + @"\Vita3K\Vita3K\ux0\user", e + @"\portable\fs\ux0\user"); break;
                case "ryujinx" or "ryubing": All(roam + @"\Ryujinx\bis\user\save", e + @"\portable\bis\user\save"); break;
                case "shadps4": All(e + @"\user\savedata", e + @"\user\home", roam + @"\shadPS4\savedata", roam + @"\shadPS4\home"); break;
                case "retroarch": All(e + @"\saves", roam + @"\RetroArch\saves"); break;
                case "mesen": All(docs + @"\Mesen\Saves", docs + @"\Mesen2\Saves", e + @"\Saves"); break;
                case "ares": All(e + @"\Saves", local + @"\ares\Saves"); break;
                case "yuzu" or "suyu" or "eden" or "citron" or "sudachi": foreach (var d in new[] { e + @"\user", roam + @"\" + name }) All(d + @"\nand\user\save"); break;
            }
            if (name == "melonds" && File.Exists(e + @"\melonDS.toml")) foreach (Match m in Regex.Matches(File.ReadAllText(e + @"\melonDS.toml"), "SaveFilePath\\s*=\\s*\"([^\"]+)\"")) if (Path.IsPathRooted(Regex.Unescape(m.Groups[1].Value))) all.Add(new(Regex.Unescape(m.Groups[1].Value), "stem", stem));
            all.Add(new(e, "guess"));
        }
        else if (g.Id.StartsWith("pc:") && Updates.Port(g.Target) is { } repo)
        {
            var e = Path.GetDirectoryName(g.Target)!; all.Add(new(e, "guess")); var names = new[] { Path.GetFileNameWithoutExtension(g.Target), repo.Split('/')[1], g.Original ?? g.Name }.Select(Updates.Bare).Where(n => n.Length > 2).ToHashSet();
            foreach (var up in new[] { roam, local, home + @"\Saved Games", docs + @"\My Games", docs }) if (Directory.Exists(up)) try { foreach (var d in Directory.EnumerateDirectories(up)) if (names.Contains(Updates.Bare(Path.GetFileName(d)))) All(d); } catch (UnauthorizedAccessException) { }
        }
        return all.Where(r => Directory.Exists(r.Dir)).DistinctBy(r => (r.Dir.ToLowerInvariant(), r.How)).ToList();
    }

    static bool Fits(Root r, string file)
    {
        if (Never.IsMatch(Path.GetFileName(file))) return false; var up = Path.GetDirectoryName(file)!;
        if (r.How == "stem") return up.Equals(r.Dir, StringComparison.OrdinalIgnoreCase) && Path.GetFileName(file).StartsWith(r.Stem + ".", StringComparison.OrdinalIgnoreCase) && Ext.IsMatch(file);
        var rel = Path.GetRelativePath(r.Dir, file); if (rel.StartsWith("..") || Path.IsPathRooted(rel)) return false; var parts = rel.Split('\\')[..^1]; if (parts.Any(p => Skip.IsMatch(p))) return false;
        return r.How == "all" || Ext.IsMatch(file) || parts.Any(p => Place.IsMatch(p));
    }

    static IEnumerable<FileInfo> Walk(string dir, int deep)
    {
        FileSystemInfo[] all; try { all = new DirectoryInfo(dir).GetFileSystemInfos(); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { yield break; }
        foreach (var x in all)
            if (x is FileInfo f) yield return f;
            else if (deep > 0 && (x.Attributes & FileAttributes.ReparsePoint) == 0 && !Skip.IsMatch(x.Name)) foreach (var y in Walk(x.FullName, deep - 1)) yield return y;
    }

    /// <summary>The save files this game wrote since it started, and the ones beside them.</summary>
    static HashSet<string> Changed(List<Root> roots, DateTime since)
    {
        var got = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var r in roots) foreach (var f in Walk(r.Dir, r.How == "stem" ? 0 : r.How == "all" ? 14 : 5))
        {
            if (f.LastWriteTimeUtc < since || f.Length > Big || !Fits(r, f.FullName)) continue; got.Add(f.FullName);
            // The rest of its folder belongs to the same save. Files right in the main folder are other games' own
            if (r.How == "stem" || f.DirectoryName!.Equals(r.Dir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase) || r.How == "guess" && !Place.IsMatch(Path.GetFileName(f.DirectoryName)) || Ext.IsMatch(f.Name)) continue;
            var beside = f.Directory!.GetFiles().Where(x => Fits(r, x.FullName) && x.Length <= Big).ToList(); if (beside.Count <= 500 && beside.Sum(x => x.Length) <= Big) foreach (var x in beside) got.Add(x.FullName);
        }
        return got;
    }

    static string Clean(string s) { var n = string.Concat(s.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? ' ' : c)).Trim(' ', '.'); return n == "" ? "Game" : n[..Math.Min(90, n.Length)].Trim(); }
    static string Home(string folder, Game g) => Path.Combine(folder, Clean($"{g.Original ?? g.Name} ({g.Source})"));
    static string Hash(string file) { using var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); return Convert.ToHexString(SHA256.HashData(s)); }

    public static List<(string Dir, Copy Copy)> List(string folder, Game g)
    {
        var all = new List<(string, Copy)>(); var home = Home(folder, g); if (!Directory.Exists(home)) return all;
        foreach (var d in Directory.EnumerateDirectories(home)) try { if (File.Exists(d + @"\winii.json") && JsonSerializer.Deserialize<Copy>(File.ReadAllText(d + @"\winii.json"), Store.Json) is { } c && c.Game == g.Id) all.Add((d, c)); } catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { }
        return all.OrderByDescending(x => x.Item2.When).ToList();
    }

    /// <summary>Backs up after playing. Returns whether there was anything new, and adds what it learned about the game's files to known.</summary>
    public static bool After(string folder, Game g, List<Root> roots, DateTime since, List<string> known)
    {
        var now = Changed(roots, since); if (now.Count == 0) return false;
        foreach (var f in now) if (!known.Contains(f, StringComparer.OrdinalIgnoreCase)) known.Add(f);
        return Put(folder, g, known, false) != null;
    }

    static string? Put(string folder, Game g, List<string> known, bool undo, string? spare = null)
    {
        var files = known.Where(File.Exists).ToList(); if (files.Count == 0) return null; var hashes = files.Select(Hash).ToList(); var before = List(folder, g);
        bool Same(Copy c) => c.Files.Count == files.Count && files.Select((f, i) => (f, i)).All(x => c.Files.Any(k => k.From.Equals(x.f, StringComparison.OrdinalIgnoreCase) && k.Hash == hashes[x.i]));
        if (before.Count > 0 && Same(before[0].Copy)) return null;
        var home = Home(folder, g); Directory.CreateDirectory(home); var at = DateTime.Now; var dir = Path.Combine(home, at.ToString("yyyy-MM-dd HH.mm.ss")); for (var i = 2; Directory.Exists(dir); i++) dir = Path.Combine(home, $"{at:yyyy-MM-dd HH.mm.ss} ({i})");
        var part = dir + ".part"; var copy = new Copy { Game = g.Id, Name = g.Name, When = new DateTimeOffset(at).ToUnixTimeMilliseconds(), Undo = undo }; var dirs = files.Select(f => Path.GetDirectoryName(f)!).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        try
        {
            for (var i = 0; i < files.Count; i++)
            {
                var rel = Path.Combine((dirs.FindIndex(d => d.Equals(Path.GetDirectoryName(files[i]), StringComparison.OrdinalIgnoreCase)) + 1).ToString(), Path.GetFileName(files[i])); var to = Path.Combine(part, rel); Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                File.Copy(files[i], to, true); if (Hash(to) != hashes[i]) throw new IOException($"{Path.GetFileName(files[i])} was still changing"); copy.Files.Add(new Kept { From = files[i], At = rel, Hash = hashes[i] });
            }
            File.WriteAllText(part + @"\winii.json", JsonSerializer.Serialize(copy, Store.Json)); Directory.Move(part, dir);
        }
        catch { try { if (Directory.Exists(part)) Directory.Delete(part, true); } catch (IOException) { } throw; }
        foreach (var old in List(folder, g).Skip(Keep).Where(o => o.Dir != spare)) try { Directory.Delete(old.Dir, true); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        return dir;
    }

    /// <summary>Puts an older save back, after backing up the one that's there now.</summary>
    public static void Restore(string folder, Game g, List<Root> roots, long when, List<string> known)
    {
        var (dir, copy) = List(folder, g).FirstOrDefault(x => x.Copy.When == when); if (dir == null) throw new Exception("That backup isn't there anymore");
        foreach (var f in copy.Files)
        {
            // The list of files sits in a folder anyone can change, so only places this game's saves really go are written to
            if (!Path.IsPathRooted(f.From) || Path.GetFullPath(f.From) != f.From || !roots.Any(r => Fits(r, f.From)) || Path.IsPathRooted(f.At) || f.At.Split('\\', '/').Contains("..")) throw new Exception("This backup is for a place Winii doesn't recognize, so nothing was changed");
            if (!File.Exists(Path.Combine(dir, f.At)) || Hash(Path.Combine(dir, f.At)) != f.Hash) throw new Exception("This backup is damaged, so nothing was changed");
        }
        foreach (var f in copy.Files) if (!known.Contains(f.From, StringComparer.OrdinalIgnoreCase)) known.Add(f.From);
        Put(folder, g, known, true, dir);
        var fresh = new List<string>(); var done = new List<(string To, string? Old)>();
        try
        {
            foreach (var f in copy.Files) { Directory.CreateDirectory(Path.GetDirectoryName(f.From)!); File.Copy(Path.Combine(dir, f.At), f.From + ".winiinew", true); fresh.Add(f.From); } // all of them are ready before any is swapped in
            foreach (var f in fresh) { var old = File.Exists(f) ? f + ".winiiold" : null; if (old != null) File.Move(f, old, true); done.Add((f, old)); File.Move(f + ".winiinew", f); File.SetLastWriteTime(f, DateTime.Now); }
        }
        catch { foreach (var (to, old) in done) try { if (old != null) File.Move(old, to, true); else File.Delete(to); } catch (IOException) { } throw; }
        finally { foreach (var f in fresh) try { File.Delete(f + ".winiinew"); if (File.Exists(f)) File.Delete(f + ".winiiold"); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } }
    }
}
