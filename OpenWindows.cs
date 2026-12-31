using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;

namespace Winii;

/// <summary>A window that's open right now, the same ones Alt+Tab shows.</summary>
public record OpenWindow(IntPtr Handle, string Title, string? Exe, string? Family, bool Minimized);

/// <summary>Finds the open windows, takes small pictures of them, and switches to one. Pictures stay in memory only.</summary>
public static class OpenWindows
{
    delegate bool Each(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Each f, IntPtr p);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint which);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern nint GetStyle(IntPtr h, int which);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint how);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleBitmap(IntPtr dc, int w, int h);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] static extern bool StretchBlt(IntPtr to, int x, int y, int w, int h, IntPtr from, int x2, int y2, int w2, int h2, uint how);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int what, out int v, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int what, out RECT v, int size);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint how, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr p, int how, StringBuilder s, ref int n);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr p, ref int n, StringBuilder? s);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }

    static readonly ConcurrentDictionary<IntPtr, (byte[] Jpeg, int Version)> Shots = new(); static int _version;

    static string Text(Func<StringBuilder, int> get) { var s = new StringBuilder(300); get(s); return s.ToString(); }

    public static List<OpenWindow> List()
    {
        var all = new List<OpenWindow>(); var me = Environment.ProcessId;
        EnumWindows((h, _) =>
        {
            if (!IsWindowVisible(h)) return true; var title = Text(s => GetWindowTextW(h, s, 300)); if (title.Trim() == "") return true;
            var look = GetStyle(h, -20); var onBar = (look & 0x40000) != 0; if ((look & 0x80) != 0 || (look & 0x08000000) != 0 && !onBar || GetWindow(h, 4) != IntPtr.Zero && !onBar) return true; // tools, overlays and popups of another window
            if (DwmGetWindowAttribute(h, 14, out int cloaked, 4) == 0 && cloaked != 0) return true; // Store apps resting in the background, or on another desktop
            var kind = Text(s => GetClassNameW(h, s, 300)); if (kind is "Progman" or "WorkerW" or "Shell_TrayWnd" || kind.StartsWith("Open With Dummy")) return true; // the last is an empty one Windows makes when a link opens an app
            GetWindowThreadProcessId(h, out var pid);
            if (kind == "ApplicationFrameWindow") EnumChildWindows(h, (c, _) => { GetWindowThreadProcessId(c, out var inner); if (inner == pid) return true; pid = inner; return false; }, IntPtr.Zero); // Store apps live inside a frame
            if (pid == me) return true; var mini = IsIconic(h); if (!mini && (!GetWindowRect(h, out var r) || r.R - r.L < 60 || r.B - r.T < 40)) return true;
            string? exe = null, family = null; var p = OpenProcess(0x1000, false, pid);
            if (p != IntPtr.Zero)
            {
                var n = 1000; var s = new StringBuilder(n); if (QueryFullProcessImageNameW(p, 0, s, ref n)) exe = s.ToString();
                n = 300; s = new StringBuilder(n); if (GetPackageFamilyName(p, ref n, s) == 0) family = s.ToString(); CloseHandle(p);
            }
            all.Add(new(h, title, exe, family, mini)); return true;
        }, IntPtr.Zero);
        foreach (var gone in Shots.Keys.Where(k => !IsWindow(k))) Shots.TryRemove(gone, out _); return all;
    }

    public static string? ExeOf(int pid) { var p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return null; try { var n = 1000; var s = new StringBuilder(n); return QueryFullProcessImageNameW(p, 0, s, ref n) ? s.ToString() : null; } finally { CloseHandle(p); } }

    static readonly Dictionary<IntPtr, int> Missed = new();
    /// <summary>The open windows, holding on briefly to one that's halfway through minimizing or moving, so it doesn't blink out of the list.</summary>
    public static List<OpenWindow> Now(List<OpenWindow> before)
    {
        var now = List(); foreach (var w in now) Missed.Remove(w.Handle);
        foreach (var w in before.Where(w => now.All(n => n.Handle != w.Handle)))
            if (IsWindow(w.Handle) && IsWindowVisible(w.Handle) && (Missed[w.Handle] = Missed.GetValueOrDefault(w.Handle) + 1) <= 2) now.Add(w with { Minimized = IsIconic(w.Handle) }); else Missed.Remove(w.Handle);
        return now;
    }

    static readonly ConcurrentDictionary<string, string> Names = new();
    /// <summary>What a program calls itself.</summary>
    public static string NameOf(string exe) => Names.GetOrAdd(exe, f => { try { return FileVersionInfo.GetVersionInfo(f).FileDescription is { } d && d.Trim() != "" ? d.Trim() : Path.GetFileNameWithoutExtension(f); } catch (IOException) { return Path.GetFileNameWithoutExtension(f); } });

    public static byte[]? Picture(IntPtr h) => Shots.TryGetValue(h, out var s) ? s.Jpeg : null;
    public static int Version(IntPtr h) => Shots.TryGetValue(h, out var s) ? s.Version : 0;

    /// <summary>Takes a fresh picture. A minimized window has nothing to photograph, so it keeps its last one.</summary>
    public static void Photograph(IntPtr h)
    {
        if (IsIconic(h) || IsHungAppWindow(h) || !GetWindowRect(h, out var r)) return; int w = r.R - r.L, t = r.B - r.T; if (w is < 40 or > 8000 || t is < 40 or > 8000) return;
        var x = r; if (DwmGetWindowAttribute(h, 9, out RECT seen, 16) == 0 && seen.R > seen.L) x = seen; // without the invisible edges Windows adds
        int left = Math.Max(0, x.L - r.L), top = Math.Max(0, x.T - r.T), iw = Math.Min(w - left, x.R - x.L), ih = Math.Min(t - top, x.B - x.T); if (iw < 20 || ih < 20) return;
        var small = Math.Min(1.0, 720.0 / iw); int sw = (int)(iw * small), sh = Math.Max(1, (int)(ih * small));
        var screen = GetDC(IntPtr.Zero); IntPtr a = CreateCompatibleDC(screen), b = CreateCompatibleDC(screen), big = CreateCompatibleBitmap(screen, w, t), little = CreateCompatibleBitmap(screen, sw, sh), olda = SelectObject(a, big), oldb = SelectObject(b, little);
        try
        {
            if (!PrintWindow(h, a, 2)) return; SetStretchBltMode(b, 4); StretchBlt(b, 0, 0, sw, sh, a, left, top, iw, ih, 0xCC0020); SelectObject(b, oldb);
            var pic = new FormatConvertedBitmap(Imaging.CreateBitmapSourceFromHBitmap(little, IntPtr.Zero, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions()), System.Windows.Media.PixelFormats.Bgr24, null, 0);
            var row = (sw * 3 + 3) & ~3; var px = new byte[row * sh]; pic.CopyPixels(px, row, 0); var plain = true; for (var i = 0; plain && i < 400; i++) { int at = (int)((long)i * 7919 % sh) * row + (int)((long)i * 104729 % sw) * 3; plain = px[at] < 6 && px[at + 1] < 6 && px[at + 2] < 6; }
            if (plain) return; // some fullscreen games give a black picture
            var e = new JpegBitmapEncoder { QualityLevel = 78 }; e.Frames.Add(BitmapFrame.Create(pic)); using var m = new MemoryStream(); e.Save(m); var jpeg = m.ToArray();
            if (!Shots.TryGetValue(h, out var was) || !was.Jpeg.AsSpan().SequenceEqual(jpeg)) Shots[h] = (jpeg, ++_version);
        }
        finally { SelectObject(a, olda); SelectObject(b, oldb); DeleteObject(big); DeleteObject(little); DeleteDC(a); DeleteDC(b); ReleaseDC(IntPtr.Zero, screen); }
    }

    public static bool Alive(int pid) { try { using var p = Process.GetProcessById(pid); return !p.HasExited; } catch (Exception ex) when (ex is ArgumentException or InvalidOperationException) { return false; } catch (System.ComponentModel.Win32Exception) { return true; } }

    [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr h, uint what, IntPtr a, IntPtr b);
    /// <summary>Asks a window to close, like its own X does, so the app can still ask about unsaved work.</summary>
    public static bool Close(IntPtr h) => IsWindow(h) && PostMessageW(h, 0x112, 0xF060, IntPtr.Zero);

    public static bool Switch(IntPtr h) { if (!IsWindow(h)) return false; if (IsIconic(h)) ShowWindow(h, 9); return SetForegroundWindow(h); }
}
