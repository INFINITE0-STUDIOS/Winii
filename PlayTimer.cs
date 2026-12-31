using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Threading;

namespace Winii;

/// <summary>Counts time played for games Steam doesn't count, by watching for their running programs.</summary>
public class PlayTimer
{
    class Session
    {
        public required string Id; public Process? Process; public string[]? Folders; public Func<bool>? Running;
        public DateTime Began = DateTime.UtcNow, Last = DateTime.UtcNow; public bool Seen;
    }

    static readonly TimeSpan StartWait = TimeSpan.FromMinutes(10); // launchers may update a game before it opens
    readonly List<Session> _sessions = new();
    readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(5) };
    readonly Action<string, double> _add; // game id, seconds
    readonly Action<string>? _ended; // the game closed, or never opened
    bool _busy;

    public PlayTimer(Action<string, double> add, Action<string>? ended = null) { _add = add; _ended = ended; _timer.Tick += async (_, _) => await Tick(); }

    /// <summary>Watches one program, or any program inside a folder when a launcher starts the game for us.</summary>
    public void Start(string id, Process? process, string[]? folders, Func<bool>? running = null)
    {
        if ((process == null && folders == null && running == null) || _sessions.Any(s => s.Id == id)) return;
        _sessions.Add(new Session { Id = id, Process = process, Folders = folders?.Select(f => f.TrimEnd('\\') + "\\").ToArray(), Seen = folders == null && running == null, Running = running });
        _timer.Start();
    }

    public async Task Tick()
    {
        if (_busy) return;
        _busy = true;
        try
        {
            var running = _sessions.Any(s => s.Folders != null && s.Process == null && s.Running == null) ? await Task.Run(RunningPrograms) : new();
            var now = DateTime.UtcNow;
            foreach (var s in _sessions.ToList())
            {
                bool on;
                if (s.Running != null) { try { on = s.Running(); } catch { on = false; } }
                else if (s.Process != null) { try { on = !s.Process.HasExited; } catch { on = false; } }
                else on = running.Any(p => s.Folders!.Any(f => p.StartsWith(f, StringComparison.OrdinalIgnoreCase)));
                // A long gap between ticks means the PC slept, so don't count it.
                if (s.Seen) _add(s.Id, Math.Clamp((now - s.Last).TotalSeconds, 0, 30));
                s.Last = now;
                if (on) s.Seen = true;
                else if (s.Seen || now - s.Began > StartWait) { _sessions.Remove(s); _ended?.Invoke(s.Id); }
            }
            if (_sessions.Count == 0) _timer.Stop();
        }
        finally { _busy = false; }
    }

    static List<string> RunningPrograms()
    {
        var paths = new List<string>();
        foreach (var p in Process.GetProcesses())
            using (p)
            {
                var h = OpenProcess(0x1000, false, p.Id); // limited query: allowed even for protected games
                if (h == IntPtr.Zero) continue;
                var sb = new StringBuilder(1024); var n = sb.Capacity;
                if (QueryFullProcessImageName(h, 0, sb, ref n)) paths.Add(sb.ToString());
                CloseHandle(h);
            }
        return paths;
    }

    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int id);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder path, ref int size);
}
