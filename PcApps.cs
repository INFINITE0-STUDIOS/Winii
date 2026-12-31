using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Winii;

/// <summary>Finds the PC's apps from the same list the Start menu uses, and works out how each one is uninstalled.</summary>
public static class PcApps
{
    record Remover(string Name, string Command, string? Folder);
    static readonly string Windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows).TrimEnd('\\') + "\\";
    static readonly string[] Roots = { @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall" };
    static List<Game>? _kept, _last; static DateTime _at; static int _forgotten; // _last: for when Windows can't be asked

    /// <summary>Reading the list takes about a second, so it is kept until something is installed or removed.</summary>
    public static IEnumerable<Game> All()
    {
        if (_kept is { } kept && DateTime.UtcNow - _at < TimeSpan.FromMinutes(30)) return kept.Select(Copy).ToList(); var before = _forgotten;
        var found = new List<Game>(); Exception? wrong = null;
        var t = new Thread(() => { try { found = Read(); } catch (Exception ex) { wrong = ex; } }) { IsBackground = true }; // Windows' shell needs this kind of thread
        t.SetApartmentState(ApartmentState.STA); t.Start(); t.Join();
        if (wrong != null) { Debug.WriteLine(wrong); return (_last ?? found).Select(Copy).ToList(); }
        _last = found; if (before == _forgotten) (_at, _kept) = (DateTime.UtcNow, found); return found.Select(Copy).ToList();
    }

    public static void Forget() { Interlocked.Increment(ref _forgotten); _kept = null; }

    static Game Copy(Game g) => new() { Id = g.Id, Name = g.Name, Source = g.Source, Group = g.Group, Target = g.Target, Package = g.Package, Remover = g.Remover, RemoverName = g.RemoverName, PartOfWindows = g.PartOfWindows, Art = new(g.Art) };

    static List<Game> Read()
    {
        var list = new List<Game>(); var removers = Removers();
        var packages = XboxGames.Names().Select(n => (Full: n, Part: n.Split('_'))).Where(p => p.Part.Length == 5).GroupBy(p => $"{p.Part[0]}_{p.Part[4]}", StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => (g.FirstOrDefault(p => p.Part[2] != "neutral" || p.Part[3] == "") is { Full: not null } main ? main : g.First()).Full, StringComparer.OrdinalIgnoreCase);
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application")!)!;
        foreach (dynamic item in shell.NameSpace("shell:AppsFolder").Items())
        {
            string name = item.Name, path = item.Path, target = item.ExtendedProperty("System.Link.TargetParsingPath") as string ?? "";
            if (!IsApp(name, path, target)) continue;
            var game = new Game { Id = "app:" + path.ToLowerInvariant(), Name = name, Source = "App", Group = "apps", Target = @"shell:AppsFolder\" + path };
            game.Art["icon"] = game.Target;
            var family = target == "" && path.Contains('!') ? path[..path.IndexOf('!')] : null;
            if (family != null)
            {
                game.Package = packages.GetValueOrDefault(family);
                game.PartOfWindows = game.Package == null || XboxGames.Root(game.Package)?.StartsWith(Windows, StringComparison.OrdinalIgnoreCase) != false
                    || Regex.IsMatch(family, @"^Microsoft\.(WindowsStore|SecHealthUI|DesktopAppInstaller|StorePurchaseApp)_", RegexOptions.IgnoreCase);
            }
            else if (target.StartsWith("::") || target == "") game.PartOfWindows = true;
            else if (Match(name, target, removers) is { } r) (game.Remover, game.RemoverName) = (r.Command, r.Name);
            list.Add(game);
        }
        return list;
    }

    /// <summary>Leaves out web links, help files, uninstallers, games' own shortcuts and Windows' admin tools.</summary>
    static bool IsApp(string name, string path, string target)
    {
        if (path.Contains("://") || target.Contains("://") || target.Contains(@"\steamapps\", StringComparison.OrdinalIgnoreCase)) return false;
        if (Regex.IsMatch(target, @"\.(url|html?|txt|ini|chm|pdf|md|msc|rtf)$", RegexOptions.IgnoreCase)) return false;
        if (Regex.IsMatch(name, @"^(un)?install\b|\buninstall\b|release notes|documentation|\bmanuals?\b|\bmodule docs\b|\bread ?me\b", RegexOptions.IgnoreCase)) return false;
        if (path is "Microsoft.Windows.Explorer") return true;
        return !target.StartsWith(Windows, StringComparison.OrdinalIgnoreCase) && !target.StartsWith("::");
    }

    static List<Remover> Removers()
    {
        var list = new List<Remover>();
        foreach (var hive in new[] { Registry.LocalMachine, Registry.CurrentUser })
            foreach (var root in Roots)
            {
                using var all = hive.OpenSubKey(root); if (all == null) continue;
                foreach (var k in all.GetSubKeyNames())
                {
                    using var key = all.OpenSubKey(k); if (key == null || key.GetValue("SystemComponent") is 1) continue;
                    if (key.GetValue("DisplayName") is not string name || key.GetValue("UninstallString") is not string command || command.Contains("steam://")) continue;
                    var folder = (key.GetValue("InstallLocation") as string)?.Trim('"', ' ').Replace('/', '\\');
                    // No folder given: the uninstaller usually sits in the program's own folder
                    if (string.IsNullOrEmpty(folder) && Parse(command) is { } c && Path.IsPathRooted(c.Exe) && !Regex.IsMatch(c.Exe, @"\\(Package Cache|Installer2?|InstallShield Installation Information|Windows)\\", RegexOptions.IgnoreCase)) folder = Path.GetDirectoryName(c.Exe);
                    list.Add(new(name.Trim(), command, string.IsNullOrEmpty(folder) || folder.Length < 4 ? null : folder.TrimEnd('\\') + "\\"));
                }
            }
        return list;
    }

    /// <summary>Where a program with its own uninstaller lives, by the name it gives itself.</summary>
    public static string? InstallFolder(string? name) => name == null ? null : Removers().FirstOrDefault(r => r.Name == name)?.Folder;

    static Remover? Match(string name, string target, List<Remover> all) =>
        all.Where(r => r.Folder != null && target.StartsWith(r.Folder, StringComparison.OrdinalIgnoreCase)).OrderByDescending(r => r.Folder!.Length).ThenByDescending(r => ArtSite.Alike(name, r.Name)).FirstOrDefault()
        ?? all.Select(r => (r, Score: ArtSite.Alike(name, r.Name))).Where(x => x.Score >= 0.75).OrderByDescending(x => x.Score).Select(x => x.r).FirstOrDefault();

    /// <summary>Splits an uninstall command into its program and the rest.</summary>
    public static (string Exe, string Args)? Parse(string command)
    {
        command = Environment.ExpandEnvironmentVariables(command.Trim());
        var m = Regex.Match(command, "^\"([^\"]+)\"\\s*(.*)$"); if (!m.Success) m = Regex.Match(command, @"^(.+?\.exe)(?:\s+(.*))?$", RegexOptions.IgnoreCase);
        if (!m.Success) return null;
        string exe = m.Groups[1].Value, args = m.Groups[2].Value;
        // Some installers list "change" instead of "remove"
        if (Path.GetFileNameWithoutExtension(exe).Equals("msiexec", StringComparison.OrdinalIgnoreCase)) args = Regex.Replace(args, @"^/I", "/X", RegexOptions.IgnoreCase);
        return (exe, args);
    }

    /// <summary>Names of every uninstaller, to notice when a program is installed or removed.</summary>
    public static IEnumerable<string> Names() => new[] { Registry.LocalMachine, Registry.CurrentUser }.SelectMany(h => Roots.SelectMany(r => { using var k = h.OpenSubKey(r); return k?.GetSubKeyNames() ?? Array.Empty<string>(); }));
}
