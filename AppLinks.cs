using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Winii;

/// <summary>The other programs Winii can hand things to: the stores' own apps, Discord, and the graphics card's control panel.</summary>
public static class AppLinks
{
    static readonly string? Without = Environment.GetEnvironmentVariable("WINII_WITHOUT"); // lets tests pretend some aren't installed
    static readonly string Programs = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
    static (DateTime At, Dictionary<string, string> Found) _last;

    /// <summary>What's installed, and what to run for it. Looked up again after a minute.</summary>
    public static Dictionary<string, string> Installed()
    {
        if (DateTime.UtcNow - _last.At < TimeSpan.FromMinutes(1)) return _last.Found;
        var found = new Dictionary<string, string>();
        void Add(string name, string? run) { if (run != null && Without?.Split(',').Contains(name) != true) found[name] = run; }
        Add("steam", Handler("steam")); Add("epic", Handler("com.epicgames.launcher")); Add("discord", Handler("discord")); Add("gog", Handler("goggalaxy"));
        Add("microsoft", Package("Microsoft.WindowsStore_8wekyb3d8bbwe", "App")); Add("xbox", Package("Microsoft.GamingApp_8wekyb3d8bbwe", "Microsoft.Xbox.App"));
        Add("nvidia", Package("NVIDIACorp.NVIDIAControlPanel_56jybvy8sckqj", "NVIDIACorp.NVIDIAControlPanel") ?? First(Path.Combine(Programs, @"NVIDIA Corporation\Control Panel Client\nvcplui.exe")));
        Add("amd", First(Path.Combine(Programs, @"AMD\CNext\CNext\RadeonSoftware.exe"), Path.Combine(Programs, @"AMD\CNext\CNext\RadeonSettings.exe")) ?? Package("AdvancedMicroDevicesInc-2.AMDRadeonSoftware_0a9344xs7nr4m", "AMDRadeonsoftware"));
        Add("signalrgb", First(Path.Combine(RgbHome, "SignalRgbLauncher.exe")));
        _last = (DateTime.UtcNow, found); return found;
    }

    /// <summary>Something was just installed or removed, so look again next time.</summary>
    public static void Forget() => _last = default;
    static readonly string RgbHome =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_RGB_HOME") ??
#endif
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VortxEngine");

    static string? First(params string[] files) => files.FirstOrDefault(File.Exists);

    // The program that answers a kind of link, if it's still there
    static string? Handler(string scheme)
    {
        using var key = Registry.ClassesRoot.OpenSubKey(scheme + @"\shell\open\command"); var line = Environment.ExpandEnvironmentVariables(key?.GetValue(null)?.ToString() ?? "");
        var exe = Regex.Match(line, "^\\s*\"([^\"]+)\"") is { Success: true } q ? q.Groups[1].Value : Regex.Match(line, @"^\s*(.+?\.exe)", RegexOptions.IgnoreCase).Groups[1].Value;
        return File.Exists(exe) ? exe : null;
    }

    static string? Package(string family, string app)
    {
        try { return new Windows.Management.Deployment.PackageManager().FindPackagesForUser("", family).Any() ? $@"shell:AppsFolder\{family}!{app}" : null; } catch { return null; }
    }

    /// <summary>The address that shows one product in its store's own app, or the store's front page without one.</summary>
    public static string? Store(string store, string id)
    {
        if (!Installed().ContainsKey(store) || !id.All(c => char.IsAsciiLetterOrDigit(c) || c == '-')) return null;
        return store switch
        {
            "steam" => "steam://store/" + id,
            "epic" => "com.epicgames.launcher://store/" + (id == "" ? "" : "p/" + id),
            "gog" => "goggalaxy://openGameView/" + id,
            "microsoft" => id == "" ? "ms-windows-store://home" : "ms-windows-store://pdp/?ProductId=" + id,
            "xbox" => id == "" ? "msxbox://" : "msxbox://game/?productId=" + id,
            _ => null
        };
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowW(string kind, string? title);
    /// <summary>The File Explorer window that was used last, if one is open.</summary>
    public static IntPtr Explorer() => FindWindowW("CabinetWClass", null);
}
