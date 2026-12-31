using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Winii;

/// <summary>An emulator Winii installed or the user pointed out. Home is its own folder, when Winii made it.</summary>
public class Added { public string Exe { get; set; } = ""; public string Name { get; set; } = ""; public string? Repo { get; set; } public string? Home { get; set; } }
/// <summary>An emulator the user added to the shop with a GitHub link.</summary>
public class OwnEmulator { public string Name { get; set; } = ""; public string Repo { get; set; } = ""; }

/// <summary>The maker's site gave a page to read instead of the file.</summary>
public class NoDownload : Exception { public NoDownload() : base("Its site didn't give Winii the download") { } }

/// <summary>One file to install from. Tag is the version it belongs to.</summary>
public record WinFile(string Url, string Name, long Size, string? Digest, string Tag);

/// <summary>Finds an emulator's or PC version's Windows download, and puts it in a folder of its own.</summary>
public static class Installs
{
    static readonly HttpClient Http = Make();
    static HttpClient Make() { var h = new HttpClient(new HttpClientHandler { AutomaticDecompression = System.Net.DecompressionMethods.All }) { Timeout = TimeSpan.FromMinutes(60) }; h.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (compatible; Winii/1.0)"); return h; }
    static readonly string Work = Path.Combine(Store.Dir, "updates");

    // ---------- which file ----------
    const string NotForWindows = @"linux|ubuntu|debian|fedora|haiku|bsd|mac(?!hine)|osx|darwin|cocoa|android|(?<![a-z])ios|flatpak|appimage|aarch64|arm64|(?<![a-z])arm|libretro|source|(?<![a-z])src|symbols|pdb|debug|dbg|(?<![a-z])sdk|(?<![a-z])room|switch|(?<![a-z])vita(?![a-z0-9])|(?<![a-z])wii(?![a-z])|(?<![a-z0-9])3ds|(?<![a-z])psp(?![a-z])|uwp|mcpb|msi|translations|icons|profile|runtime|rog.ally|-mod-|vfs-dump";
    static bool Has(string s, string what) => Regex.IsMatch(s, what, RegexOptions.IgnoreCase);
    public static bool IsSetup(string name) => name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && Has(name, "setup|install");

    static int Score(string name, string near)
    {
        var x64 = Has(name, "x64|x86.64|win64|amd64|windows64");
        return (Has(name, "win") ? 8 : 0) + (x64 ? 4 : 0) + (Has(name, @"\.(zip|7z)$") ? 3 : 0) - (!x64 && Has(name, "win32|i686|x86(?!.64)") ? 6 : 0) - (Has(name, "avx") ? 2 : 0) - (Has(name, "sse2") ? 1 : 0) - (Has(name, "setup|install") ? 5 : 0) + (Has(name, "msvc") ? 1 : 0)
            + (near == "" ? 0 : Regex.Split(name.ToLowerInvariant(), "[^a-z]+").Count(w => w.Length > 2 && near.Contains(w)));
    }
    /// <summary>The file for an ordinary Windows PC, or null when it isn't clear which one that is.</summary>
    public static WinFile? Pick(IEnumerable<WinFile> files, string near = "")
    {
        var all = files.Where(f => Has(f.Name, @"\.(zip|7z|exe)$") && !Has(f.Name, NotForWindows)).OrderByDescending(f => Score(f.Name, near)).ThenBy(f => f.Name.Length).ToList();
        return all.Count == 0 || all.Count > 1 && Score(all[0].Name, "") < 4 ? null : all[0];
    }

    // Emulators whose makers share them on their own site: the page, and how the newest Windows download's link looks on it
    static readonly Dictionary<string, (string Page, string Link)> Sites = new()
    {
        ["Altirra"] = ("https://www.virtualdub.org/altirra.html", @"downloads/Altirra-[\d.]+\.zip"), ["BGB"] = ("https://bgb.bircd.org/downloads.html", @"bgbw64\.zip"), ["BigPEmu"] = ("https://www.richwhitehouse.com/jaguar/index.php?content=download", @"builds/BigPEmu_v\d+\.zip"),
        ["BlastEm"] = ("https://www.retrodev.com/blastem/downloads.html", @"blastem-win64-[\d.]+\.zip"), ["ColEm"] = ("https://fms.komkon.org/ColEm/", @"ColEm\d+-Windows-bin\.zip"), ["Dolphin"] = ("https://dolphin-emu.org/download/", @"https://dl\.dolphin-emu\.org/releases/[^""']+-x64\.7z"),
        ["Eden"] = ("https://git.eden-emu.dev/eden-emu/eden/releases", @"https://stable\.eden-emu\.dev/[^""']+-amd64-msvc-standard\.zip"), ["Emulicious"] = ("https://emulicious.net/downloads/", @"https://emulicious\.net/download/emulicious-with-64-bit-java-for-windows/\?wpdmdl=\d+[^""']*"),
        ["ePSXe"] = ("https://www.epsxe.com/download.php", @"files/ePSXe20\d\d\.zip"), ["Kega Fusion"] = ("https://www.carpeludum.com/kega-fusion/", @"https://www\.carpeludum\.com/download/Fusion\d+\.zip"), ["Mednafen"] = ("https://mednafen.github.io/releases/", @"files/mednafen-[\d.]+-win64\.zip"),
        ["NO$GBA"] = ("https://problemkaputt.de/gba.htm", @"no\$gba-w\.zip"), ["Parallel Launcher"] = ("https://parallel-launcher.ca/", @"windows-releases/parallel-launcher-v[\d.]+-windows64\.zip"), ["PokeMini"] = ("https://sourceforge.net/projects/pokemini/files/", @"projects/pokemini/files/[\d.]+/pokemini_\d+_win32\.zip/download"),
        ["Redream"] = ("https://redream.io/download", @"redream\.x86_64-windows-v\d+\.\d+\.\d+\.zip"), ["Virtual Jaguar"] = ("https://icculus.org/virtualjaguar/", @"tarballs/virtualjaguar-[\d.]+-win64\.rar"), ["WinArcadia"] = ("https://amigan.yatho.com/", @"https://amigan\.1emu\.net/releases/WinArcadia-bin\.rar"),
    };
    public static async Task<WinFile?> FromSite(string name)
    {
        try
        {
            using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(25)); var tag = await RetroShop.VersionOf(name) ?? "";
            if (name == "RetroArch") return tag == "" ? null : new($"https://buildbot.libretro.com/stable/{tag}/windows/x86_64/RetroArch.7z", "RetroArch.7z", 0, null, tag);
            if (!Sites.TryGetValue(name, out var at)) return null;
            using var res = await Http.GetAsync(at.Page, stop.Token); if (!res.IsSuccessStatusCode) return null; var text = System.Net.WebUtility.HtmlDecode(await res.Content.ReadAsStringAsync(stop.Token));
            var m = Regex.Match(text, @"(?:href|src)\s*=\s*[""']?((?:[^""'\s>]*/)?" + at.Link + @")", RegexOptions.IgnoreCase); if (!m.Success) return null;
            var url = new Uri(res.RequestMessage!.RequestUri!, m.Groups[1].Value); if (url.Scheme != "https") return null;
            var file = Regex.Match(url.AbsolutePath, @"[^/]+\.(zip|7z|rar)").Value; return new(url.ToString(), file == "" ? name + ".zip" : Uri.UnescapeDataString(file), 0, null, tag);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or UriFormatException) { return null; }
    }

    /// <summary>The newest Windows download of an emulator or a PC version. Null if it has none Winii can get.</summary>
    public static async Task<WinFile?> Find(string name, string? repo)
    {
        if (repo != null) foreach (var r in await Updates.Releases(repo)) if (Pick(Updates.Files(r)) is { } f) return f;
        return await FromSite(name);
    }

    // ---------- getting it ----------
    public static async Task Get(WinFile file, string to, Action<int> at)
    {
        using var ask = new HttpRequestMessage(HttpMethod.Get, file.Url); if (ask.RequestUri!.Host.EndsWith("sourceforge.net")) { ask.Headers.UserAgent.Clear(); ask.Headers.UserAgent.ParseAdd("Winii/1.0"); } // it gives browsers a waiting page first
        using var res = await Http.SendAsync(ask, HttpCompletionOption.ResponseHeadersRead); res.EnsureSuccessStatusCode(); if (res.Content.Headers.ContentType?.MediaType == "text/html") throw new NoDownload();
        var size = file.Size > 0 ? file.Size : res.Content.Headers.ContentLength ?? 0; using (var from = await res.Content.ReadAsStreamAsync())
        using (var into = File.Create(to))
        {
            var buf = new byte[1 << 17]; long done = 0; int n;
            while ((n = await from.ReadAsync(buf)) > 0) { await into.WriteAsync(buf.AsMemory(0, n)); done += n; if (file.Size > 0 && done > file.Size) throw new Exception("The download wasn't what it said it would be"); if (size > 0) at((int)Math.Min(90, done * 90 / size)); }
            if (size > 0 && done != size) throw new Exception("The download stopped partway");
        }
        if (file.Digest?.StartsWith("sha256:") == true) await Task.Run(() => { using var s = File.OpenRead(to); if (!Convert.ToHexString(SHA256.HashData(s)).Equals(file.Digest[7..], StringComparison.OrdinalIgnoreCase)) throw new Exception("The download was damaged"); });
    }

    public static void Unpack(string pack, string into)
    {
        Directory.CreateDirectory(into); if (pack.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)) try { System.IO.Compression.ZipFile.ExtractToDirectory(pack, into); return; } catch (InvalidDataException) { } // refuses files that would land outside the folder. Some zips use a method only tar knows
        using var tar = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "tar.exe")) { ArgumentList = { "-xf", pack, "-C", into }, CreateNoWindow = true, UseShellExecute = false })!;
        if (!tar.WaitForExit(600000)) { try { tar.Kill(); } catch (InvalidOperationException) { } throw new Exception("Windows couldn't open the download"); } if (tar.ExitCode != 0) throw new Exception("Windows couldn't open the download");
    }

    /// <summary>What a downloaded .exe is: a setup program, a packed folder that unpacks itself, or the program itself.</summary>
    static string KindOf(string exe)
    {
        if (IsSetup(exe)) return "setup"; using var s = File.OpenRead(exe); var b = new byte[(int)Math.Min(s.Length, 3 << 20)]; s.ReadExactly(b); var text = Encoding.Latin1.GetString(b);
        if (text.Contains("NullsoftInst") || text.Contains("Nullsoft.NSIS") || text.Contains("Inno Setup") || text.Contains(".wixburn")) return "setup";
        return text.IndexOf("7z\u00BC\u00AF\u0027\u001C", StringComparison.Ordinal) > 0 && Has(Path.GetFileName(exe), "^mame") ? "packed" : "program";
    }

    /// <summary>Which of the unpacked programs is the one to start. Null when there's none.</summary>
    public static string? MainProgram(string folder, string name, bool emulator)
    {
        const string helpers = @"setup|install|unins|updat|crash|report|probe|config|tool|helper|import|extract|username|compiler|prepare|editor|companion|shader|redist|debugger|(?<![a-z])(dxc|tests?|cli|ldr)(?![a-z])|room|big ?picture|steam$";
        var all = Directory.EnumerateFiles(folder, "*.exe", SearchOption.AllDirectories).Select(f => (File: f, Name: Path.GetFileNameWithoutExtension(f), Deep: Path.GetRelativePath(folder, f).Count(c => c == '\\'))).ToList(); if (all.Count == 0) return null;
        var good = all.Where(f => !Has(f.Name, helpers)).ToList(); if (good.Count == 0) good = all; var top = good.Min(f => f.Deep); good = good.Where(f => f.Deep == top).ToList(); var bare = Updates.Bare(name); if (bare.Length > 4) bare = bare[..4];
        // Most PC versions with a launcher need it, while an emulator's launcher can't be told which game to open
        return good.OrderByDescending(f => Has(f.Name, @"launcher|^play\b") != emulator).ThenByDescending(f => emulator && Updates.Bare(f.Name).StartsWith(bare)).ThenByDescending(f => new FileInfo(f.File).Length).First().File;
    }

    static string Safe(string name) => Regex.Replace(name, @"[<>:""/\\|?*\x00-\x1f]+", " ").Trim(' ', '.') is { Length: > 0 } s ? s[..Math.Min(60, s.Length)].Trim() : "Emulator";

    /// <summary>The folder it'll get inside the one the user chose. Throws, saying why, when it can't go there.</summary>
    public static string Room(string chosen, string name)
    {
        var to = Path.Combine(chosen, Safe(name)); if (Path.GetFileName(chosen.TrimEnd('\\')).Equals(Safe(name), StringComparison.OrdinalIgnoreCase) && !Directory.EnumerateFileSystemEntries(chosen).Any()) to = chosen;
        if (File.Exists(to) || Directory.Exists(to) && Directory.EnumerateFileSystemEntries(to).Any()) throw new Exception($"There's already something called {Safe(name)} in that folder. Choose another one");
        var test = Path.Combine(chosen, ".winii-" + Guid.NewGuid().ToString("N")[..8]); try { Directory.CreateDirectory(test); Directory.Delete(test); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { throw new Exception("Windows won't let Winii put things in that folder. Choose another one"); }
        return to;
    }

    /// <summary>Installs into the folder and gives the program to start. If it turns out to be a setup program, gives that instead, still in Winii's own folder.</summary>
    public static async Task<(string? Exe, string? Setup)> Install(WinFile file, string? home, string name, bool emulator, Action<int> at)
    {
        var tmp = Path.Combine(Work, Guid.NewGuid().ToString("N")[..8]); string? part = null; var keep = false;
        try
        {
            Directory.CreateDirectory(tmp); var pack = Path.Combine(tmp, Safe(file.Name)); await Get(file, pack, at);
            return await Task.Run<(string?, string?)>(() =>
            {
                var kind = pack.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? KindOf(pack) : "packed";
                if (kind == "setup") { try { File.WriteAllText(pack + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n"); } catch (IOException) { } keep = true; return (null, pack); } // so Windows checks it, as it would for one from a browser
                if (home == null) throw new Exception("Choose where to install it first");
                part = Path.Combine(Path.GetDirectoryName(home.TrimEnd('\\'))!, ".winii-" + Guid.NewGuid().ToString("N")[..8]); at(92);
                if (kind == "packed") Unpack(pack, part); else { Directory.CreateDirectory(part); File.Copy(pack, Path.Combine(part, Path.GetFileName(pack))); }
                var root = part; while (!Directory.EnumerateFiles(root).Any() && Directory.EnumerateDirectories(root).Take(2).ToList() is [var only]) root = only; // most are packed inside a folder
                if (!Directory.EnumerateFileSystemEntries(root).Any()) throw new Exception("There was nothing in the download"); at(97);
                if (Directory.Exists(home)) Directory.Delete(home); // it's empty
                for (var i = 0; ; i++) try { Directory.Move(root, home); break; } catch (IOException) when (i < 8) { Thread.Sleep(400); } catch (UnauthorizedAccessException) when (i < 8) { Thread.Sleep(400); } // Windows may still be checking the new files
                return (MainProgram(home, name, emulator), null);
            });
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { throw new Exception("The download didn't work. Try again later"); }
        catch (IOException ex) when ((ex.HResult & 0xFFFF) is 112 or 39) { throw new Exception("There isn't enough room on that drive"); }
        finally { foreach (var d in new[] { part, keep ? null : tmp }) if (d != null && Directory.Exists(d)) try { Directory.Delete(d, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
    }

    // ---------- what its GitHub page says ----------
    public record Page(string Repo, string About, string Readme, string Tag, string Notes, string When);
    static readonly ConcurrentDictionary<string, Page> Pages = new();
    public static Page? Known(string repo) => Pages.GetValueOrDefault(repo);
    static async Task<string?> Text(string url) { using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(20)); try { using var res = await Http.GetAsync(url, stop.Token); return res.StatusCode == System.Net.HttpStatusCode.NotFound ? "" : res.IsSuccessStatusCode ? await res.Content.ReadAsStringAsync(stop.Token) : null; } catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return null; } }

    /// <summary>A project's page as it is on GitHub right now: its description, its readme and the newest version's notes, both already formatted by GitHub. Null if it can't be reached, and an empty one if there's no such project.</summary>
    public static async Task<Page?> About(string repo)
    {
        var main = Text($"{Updates.Web}/{repo}"); var feed = Text($"{Updates.Web}/{repo}/releases.atom"); var html = await main; var atom = await feed ?? ""; if (html == null) return null; if (html == "") return new(repo, "", "", "", "", "");
        var a = html.IndexOf("<article class=\"markdown-body", StringComparison.Ordinal); var b = a < 0 ? -1 : html.IndexOf("</article>", a, StringComparison.Ordinal); var readme = b < 0 ? "" : html[a..(b + 10)];
        var about = System.Net.WebUtility.HtmlDecode(Regex.Match(html, @"<meta (?:name|property)=""(?:og:)?description"" content=""([^""]*)""").Groups[1].Value); about = Regex.Replace(about, @"\s*(- \S+/\S+\s*$|Contribute to \S+ development by creating an account on GitHub\.?\s*$)", "").Trim();
        // The newest finished version, or the newest of any kind if there's no finished one
        var tag = await RetroShop.LatestTag(repo); var entries = Regex.Matches(atom, "<entry>(.*?)</entry>", RegexOptions.Singleline).Select(m => m.Groups[1].Value).ToList();
        string TagOf(string e) => Uri.UnescapeDataString(System.Net.WebUtility.HtmlDecode(Regex.Match(e, @"/releases/tag/([^""]+)""").Groups[1].Value)); var entry = entries.FirstOrDefault(e => tag != null && TagOf(e) == tag) ?? (tag == null ? entries.FirstOrDefault() : null);
        var page = new Page(repo, about, readme, tag ?? (entry == null ? "" : TagOf(entry)), entry == null ? "" : System.Net.WebUtility.HtmlDecode(Regex.Match(entry, @"<content[^>]*>(.*?)</content>", RegexOptions.Singleline).Groups[1].Value), entry == null ? "" : Regex.Match(entry, "<updated>([^<]+)").Groups[1].Value);
        return Pages[repo] = page;
    }
}
