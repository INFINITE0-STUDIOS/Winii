using Microsoft.Win32;

namespace Winii;

/// <summary>Opening Winii when the user signs in to Windows. Windows keeps the list, so this always shows what will really happen.</summary>
public static class Startup
{
    const string Run = @"Software\Microsoft\Windows\CurrentVersion\Run", Allowed = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
#if DEBUG
    const string Name = "Winii Test";
#else
    const string Name = "Winii";
#endif
    static string Command => $"\"{Environment.ProcessPath}\"";

    public static bool On
    {
        get
        {
            using var run = Registry.CurrentUser.OpenSubKey(Run); using var allowed = Registry.CurrentUser.OpenSubKey(Allowed);
            if (!string.Equals(run?.GetValue(Name) as string, Command, StringComparison.OrdinalIgnoreCase)) return false;
            return allowed?.GetValue(Name) is not byte[] { Length: > 0 } b || (b[0] & 1) == 0; // Task Manager can turn it off too, which makes this odd
        }
    }

    public static void Set(bool on)
    {
        using var run = Registry.CurrentUser.CreateSubKey(Run); using var allowed = Registry.CurrentUser.OpenSubKey(Allowed, true);
        allowed?.DeleteValue(Name, false); // forget an earlier "off" from Task Manager
        if (on) run.SetValue(Name, Command); else run.DeleteValue(Name, false);
    }
}
