using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

namespace Winii;

/// <summary>Sleep, log out, shut down and restart. None of them force programs closed, so Windows still asks about unsaved work.</summary>
public static class Power
{
    [DllImport("user32.dll", SetLastError = true)] static extern bool ExitWindowsEx(uint flags, uint reason);
    [DllImport("powrprof.dll", SetLastError = true)] static extern bool SetSuspendState(bool hibernate, bool force, bool noWake);

    /// <summary>Returns what went wrong, or null.</summary>
    public static async Task<string?> Do(string what)
    {
        if (what is not ("logout" or "sleep" or "shutdown" or "restart")) return null;
#if DEBUG
        await Task.CompletedTask; return $"Practice only: {what}"; // test builds never touch the PC
#else
        switch (what)
        {
            case "logout": return ExitWindowsEx(0, 0) ? null : "Windows couldn't log out";
            case "sleep": return await Task.Run(() => SetSuspendState(false, false, false)) ? null : "This PC couldn't go to sleep"; // returns after waking up
            default:
                using (var p = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "shutdown.exe"), what == "restart" ? "/r /t 0" : "/s /t 0") { UseShellExecute = false, CreateNoWindow = true })!)
                { await p.WaitForExitAsync(); return p.ExitCode == 0 ? null : what == "restart" ? "Windows couldn't restart" : "Windows couldn't shut down"; }
        }
#endif
    }
}
