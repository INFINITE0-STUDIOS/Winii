using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Microsoft.Win32;

namespace Winii;

/// <summary>Finds installed games from the Xbox app and the Microsoft Store, from the list of app packages Windows keeps for this user.</summary>
public static class XboxGames
{
    const string Packages = @"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages";

    /// <summary>Names of every package, to notice when something is installed or removed.</summary>
    public static IEnumerable<string> Names() { using var all = Registry.CurrentUser.OpenSubKey(Packages); return all?.GetSubKeyNames() ?? Array.Empty<string>(); }

    /// <summary>Where a package is installed.</summary>
    public static string? Root(string package) { using var k = Registry.CurrentUser.OpenSubKey(Packages + "\\" + package); return k?.GetValue("PackageRootFolder") as string; }

    public static IEnumerable<Game> All()
    {
        using var all = Registry.CurrentUser.OpenSubKey(Packages); if (all == null) yield break;
        foreach (var full in all.GetSubKeyNames())
        {
            using var key = all.OpenSubKey(full);
            if (key?.GetValue("PackageRootFolder") is not string root || full.Split('_') is not { Length: 5 } part) continue;
            // Parts of Windows' own Xbox features also talk to Xbox Live, but they aren't games
            if (Regex.IsMatch(part[0], @"^Microsoft\.(Xbox|Gaming)", RegexOptions.IgnoreCase)) continue;
            Game? game = null;
            try { game = Read(root, $"{part[0]}_{part[4]}", key.GetValue("DisplayName") as string); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Xml.XmlException) { }
            if (game != null) { game.Package = full; yield return game; }
        }
    }

    /// <summary>Uninstalls one game for this user with Windows' own command. Returns what went wrong, or null.</summary>
    public static async Task<string?> Remove(string package)
    {
        if (!Regex.IsMatch(package, "^[A-Za-z0-9._-]+$")) return "Windows doesn't recognize that game"; // it goes into a script, so nothing else is allowed
        var practice = "";
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_PRACTICE") != null) practice = " -WhatIf";
#endif
        var info = new System.Diagnostics.ProcessStartInfo("powershell.exe") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true };
        foreach (var a in new[] { "-NoProfile", "-NonInteractive", "-Command", $"$ProgressPreference='SilentlyContinue'; try {{ Remove-AppxPackage -Package '{package}' -ErrorAction Stop{practice} }} catch {{ [Console]::Error.Write($_.Exception.Message); exit 1 }}" }) info.ArgumentList.Add(a);
        using var p = System.Diagnostics.Process.Start(info)!;
        var said = p.StandardOutput.ReadToEndAsync(); var wrong = await p.StandardError.ReadToEndAsync(); await said; await p.WaitForExitAsync();
        if (p.ExitCode == 0) return null;
        return wrong.Contains("0x80073D02") ? "It's still running. Close it and try again" : wrong.Contains("0x80073CF1") ? "It's already gone" : "Windows couldn't remove it. Try the Xbox app or Windows Settings";
    }

    static Game? Read(string root, string family, string? shown)
    {
        string config = Path.Combine(root, "MicrosoftGame.config"), manifest = Path.Combine(root, "AppxManifest.xml");
        if (!File.Exists(manifest)) return null;
        var isGame = File.Exists(config); var text = File.ReadAllText(manifest);
        // Older Store games have no game file, but their manifest says they use Xbox Live
        if (!isGame && !Regex.IsMatch(text, @"ms-xbl-|xboxLive|Microsoft\.Xbox\.Services", RegexOptions.IgnoreCase)) return null;
        var app = XDocument.Parse(text).Descendants().FirstOrDefault(e => e.Name.LocalName == "Application" && e.Elements().Any(v => v.Name.LocalName == "VisualElements" && v.Attribute("AppListEntry")?.Value != "none"));
        if (app?.Attribute("Id")?.Value is not { } id) return null;
        var looks = app.Elements().First(e => e.Name.LocalName == "VisualElements");
        var visuals = isGame ? XDocument.Load(config).Descendants().FirstOrDefault(e => e.Name.LocalName == "ShellVisuals") : null;
        string? Say(string? s) => string.IsNullOrWhiteSpace(s) || s.StartsWith("ms-resource:") ? null : s.StartsWith("@{") ? Resolve(s) : s;
        var name = Say(visuals?.Attribute("DefaultDisplayName")?.Value) ?? Say(looks.Attribute("DisplayName")?.Value) ?? Say(shown); if (name == null) return null;
        var game = new Game { Id = "xbox:" + family, Name = name, Source = "Xbox", Group = "xbox", Target = $@"shell:AppsFolder\{family}!{id}", Folders = Real(root) };
        var logo = new[] { visuals?.Attribute("Square480x480Logo"), visuals?.Attribute("Square150x150Logo"), looks.Attribute("Square150x150Logo") }.Select(a => game.Folders!.Reverse().Select(f => Picture(f, a?.Value)).FirstOrDefault(p => p != null)).FirstOrDefault(p => p != null);
        if (logo != null) game.Art["icon"] = logo;
        return game;
    }

    /// <summary>The package folder is often a link to where the Xbox app really keeps the game; its program can run from either.</summary>
    static string[] Real(string root)
    {
        // Windows won't let us open the folder itself, only ask where it leads
        try { return new DirectoryInfo(root).LinkTarget is { } to ? new[] { root, Path.GetFullPath(to, Path.GetDirectoryName(root)!) } : new[] { root }; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return new[] { root }; }
    }

    /// <summary>A logo is named without its size: "Logo.png" can really be "Logo.scale-200.png". Takes the biggest.</summary>
    static string? Picture(string root, string? path)
    {
        if (string.IsNullOrEmpty(path)) return null;
        var full = Path.GetFullPath(Path.Combine(root, path)); if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return null;
        var dir = Path.GetDirectoryName(full)!; string bare = Path.Combine(dir, Path.GetFileNameWithoutExtension(full)), ext = Path.GetExtension(full);
        try { if (Directory.EnumerateFiles(dir, Path.GetFileName(bare) + "*" + ext).Where(f => !f.Contains("contrast", StringComparison.OrdinalIgnoreCase)).OrderByDescending(f => new FileInfo(f).Length).FirstOrDefault() is { } best) return best; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } // can't list it, so try the usual names
        return new[] { ".scale-400", ".scale-200", ".scale-150", ".scale-125", ".scale-100", "" }.Select(size => bare + size + ext).FirstOrDefault(File.Exists);
    }

    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)] static extern int SHLoadIndirectString(string source, StringBuilder text, int size, IntPtr reserved);
    static string? Resolve(string s) { var b = new StringBuilder(512); return SHLoadIndirectString(s, b, b.Capacity, IntPtr.Zero) == 0 && b.Length > 0 ? b.ToString() : null; }
}
