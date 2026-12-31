using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Winii;

public record Photo(string Name, string File, long When, long Version);

/// <summary>Screenshots, all PNG files in one folder of the user's own.</summary>
public static class Gallery
{
    public static readonly string Dir =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_GALLERY") ??
#endif
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Winii Gallery");

    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr how);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint how);
    [DllImport("user32.dll")] static extern bool GetMonitorInfoW(IntPtr m, ref MONITOR info);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint how);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleBitmap(IntPtr dc, int w, int h);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr to, int x, int y, int w, int h, IntPtr from, int x2, int y2, uint how);
    [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint with, uint key);
    [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct MONITOR { public int Size; public RECT All, Work; public uint Flags; }

    public static (IntPtr Window, int Pid, string? Exe) FrontProgram() { var h = GetForegroundWindow(); GetWindowThreadProcessId(h, out var pid); return (h, pid, OpenWindows.ExeOf(pid)); }
    /// <summary>The program in front, so its name can go on the picture.</summary>
    public static (IntPtr Window, string? Exe) Front() { var h = GetForegroundWindow(); GetWindowThreadProcessId(h, out var pid); return (h, OpenWindows.ExeOf(pid)); }

    /// <summary>Takes a picture of the whole screen the window is on, and returns the new file. Null when the screen only gives black.</summary>
    public static string? Take(IntPtr window, string name)
    {
        var before = SetThreadDpiAwarenessContext(-4); // real pixels, whatever size Windows shows things at
        try
        {
            var info = new MONITOR { Size = Marshal.SizeOf<MONITOR>() }; GetMonitorInfoW(MonitorFromWindow(window, 1), ref info); var r = info.All;
            var pic = Grab(r.R - r.L, r.B - r.T, (dc, screen) => BitBlt(dc, 0, 0, r.R - r.L, r.B - r.T, screen, r.L, r.T, 0x40CC0020));
            if ((pic == null || Black(pic)) && GetWindowRect(window, out var w) && w.R > w.L && w.B > w.T) pic = Grab(w.R - w.L, w.B - w.T, (dc, _) => PrintWindow(window, dc, 2)); // some games only show up this way
            if (pic == null || Black(pic)) return null;
            Directory.CreateDirectory(Dir); var file = Free($"{Clean(name)} {DateTime.Now:yyyy-MM-dd HH.mm.ss}");
            var e = new PngBitmapEncoder(); e.Frames.Add(BitmapFrame.Create(pic)); using (var o = File.Create(file + ".part")) e.Save(o); File.Move(file + ".part", file); return file;
        }
        finally { SetThreadDpiAwarenessContext(before); }
    }

    static BitmapSource? Grab(int w, int h, Func<IntPtr, IntPtr, bool> draw)
    {
        var screen = GetDC(IntPtr.Zero); IntPtr dc = CreateCompatibleDC(screen), bmp = CreateCompatibleBitmap(screen, w, h), old = SelectObject(dc, bmp);
        try { if (!draw(dc, screen)) return null; SelectObject(dc, old); var p = new FormatConvertedBitmap(Imaging.CreateBitmapSourceFromHBitmap(bmp, IntPtr.Zero, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions()), PixelFormats.Bgr24, null, 0); p.Freeze(); return p; }
        finally { SelectObject(dc, old); DeleteObject(bmp); DeleteDC(dc); ReleaseDC(IntPtr.Zero, screen); }
    }

    static bool Black(BitmapSource p)
    {
        var px = new byte[3]; for (var i = 0; i < 300; i++) { p.CopyPixels(new Int32Rect((int)((long)i * 7919 % p.PixelWidth), (int)((long)i * 104729 % p.PixelHeight), 1, 1), px, 3, 0); if (px[0] > 5 || px[1] > 5 || px[2] > 5) return false; } return true;
    }

    static string Clean(string name) { var n = string.Concat(name.Select(c => Path.GetInvalidFileNameChars().Contains(c) || c < 32 ? ' ' : c)).Trim(' ', '.'); while (n.Contains("  ")) n = n.Replace("  ", " "); return n == "" ? "Screenshot" : n[..Math.Min(80, n.Length)].Trim(); }
    static string Free(string name) { var file = Path.Combine(Dir, name + ".png"); for (var i = 2; File.Exists(file); i++) file = Path.Combine(Dir, $"{name} ({i}).png"); return file; }

    public static List<Photo> List() => !Directory.Exists(Dir) ? new() : new DirectoryInfo(Dir).EnumerateFiles("*.png").Select(f => new Photo(Path.GetFileNameWithoutExtension(f.Name), f.Name, new DateTimeOffset(f.CreationTimeUtc < f.LastWriteTimeUtc ? f.CreationTimeUtc : f.LastWriteTimeUtc).ToUnixTimeMilliseconds(), f.LastWriteTimeUtc.Ticks)).OrderByDescending(p => p.When).ToList();

    /// <summary>Only ever a PNG directly inside the gallery's own folder.</summary>
    public static string? Find(string file) => file == Path.GetFileName(file) && file.EndsWith(".png", StringComparison.OrdinalIgnoreCase) && Path.Combine(Dir, file) is var full && File.Exists(full) ? full : null;

    public static string Rename(string full, string name)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new Exception("Give the picture a name first"); var clean = Clean(name); if (clean == Path.GetFileNameWithoutExtension(full)) return full;
        var to = clean.Equals(Path.GetFileNameWithoutExtension(full), StringComparison.OrdinalIgnoreCase) ? Path.Combine(Dir, clean + ".png") : Free(clean); File.Move(full, to); return to;
    }

    /// <summary>A small copy for the gallery's grid, made once and kept with Winii's other data.</summary>
    public static byte[] Thumb(string full)
    {
        var key = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(full + File.GetLastWriteTimeUtc(full).Ticks)))[..20]; var dir = Path.Combine(Store.Dir, "thumbs"); var small = Path.Combine(dir, key + ".jpg"); if (File.Exists(small)) return File.ReadAllBytes(small);
        var b = new BitmapImage(); b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.DecodePixelWidth = 640; b.UriSource = new Uri(full); b.EndInit(); b.Freeze();
        var e = new JpegBitmapEncoder { QualityLevel = 84 }; e.Frames.Add(BitmapFrame.Create(b)); using var m = new MemoryStream(); e.Save(m); Directory.CreateDirectory(dir); var bytes = m.ToArray(); try { File.WriteAllBytes(small, bytes); } catch (IOException) { } return bytes;
    }

    /// <summary>Copies the picture itself, ready to paste into a chat or a document.</summary>
    public static void Copy(string full)
    {
        var b = new BitmapImage(); b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.UriSource = new Uri(full); b.EndInit();
        var d = new DataObject(); d.SetImage(b); d.SetData("PNG", new MemoryStream(File.ReadAllBytes(full))); Clipboard.SetDataObject(d, true);
    }
}
