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

/// <summary>Screenshots, plus pictures and videos from Chatii, in one folder of the user's own.</summary>
public static class Gallery
{
    public static readonly string Dir =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_GALLERY") is { Length: > 0 } test ? Path.GetFullPath(test) :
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
    static string Free(string name, string type = ".png") { var file = Path.Combine(Dir, name + type); for (var i = 2; File.Exists(file); i++) file = Path.Combine(Dir, $"{name} ({i}){type}"); return file; }

    public static readonly string[] Videos = { ".mp4", ".webm", ".mov", ".mkv", ".avi", ".wmv", ".flv", ".mpg", ".mpeg", ".ts", ".m2ts", ".mts", ".3gp", ".ogv" }, Types = new[] { ".png", ".jpg", ".jpeg", ".gif", ".webp" }.Concat(Videos).ToArray();
    static string TypeOf(string file) => Path.GetExtension(file).ToLowerInvariant();
    public static bool IsVideo(string file) => Videos.Contains(TypeOf(file));
    /// <summary>Saves something new under a free name, and gives the name it got.</summary>
    public static string Add(string name, string type, byte[] data) { Directory.CreateDirectory(Dir); var full = Free(Clean(name), type); File.WriteAllBytes(full, data); return Path.GetFileName(full); }

    /// <summary>A free name for something about to be made, with the time on it unless it comes from a file that has its own name.</summary>
    public static string New(string name, string type, bool time = true) { Directory.CreateDirectory(Dir); return Free(Clean(name) + (time ? $" {DateTime.Now:yyyy-MM-dd HH.mm.ss}" : ""), type); }
    /// <summary>Copies a picture or video in, whole or not at all. It keeps its date, and gives the name it got.</summary>
    public static string Bring(string from)
    {
        var type = TypeOf(from) switch { ".m4v" => ".mp4", ".jfif" => ".jpg", var t => t }; var to = New(Path.GetFileNameWithoutExtension(from), type, false); var part = to + ".part";
        try { File.Copy(from, part, true); File.SetAttributes(part, FileAttributes.Normal); File.Move(part, to); } finally { if (File.Exists(part)) File.Delete(part); } return Path.GetFileName(to);
    }

    public static List<Photo> List() => !Directory.Exists(Dir) ? new() : new DirectoryInfo(Dir).EnumerateFiles().Where(f => Types.Contains(f.Extension.ToLowerInvariant())).Select(f => new Photo(Path.GetFileNameWithoutExtension(f.Name), f.Name, new DateTimeOffset(f.CreationTimeUtc < f.LastWriteTimeUtc ? f.CreationTimeUtc : f.LastWriteTimeUtc).ToUnixTimeMilliseconds(), f.LastWriteTimeUtc.Ticks)).OrderByDescending(p => p.When).ToList();

    /// <summary>Only ever a picture or video directly inside the gallery's own folder.</summary>
    public static string? Find(string file) => file == Path.GetFileName(file) && Types.Contains(TypeOf(file)) && Path.Combine(Dir, file) is var full && File.Exists(full) ? full : null;

    public static string Rename(string full, string name)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new Exception("Give the picture a name first"); var clean = Clean(name); if (clean == Path.GetFileNameWithoutExtension(full)) return full;
        var to = clean.Equals(Path.GetFileNameWithoutExtension(full), StringComparison.OrdinalIgnoreCase) ? Path.Combine(Dir, clean + Path.GetExtension(full)) : Free(clean, Path.GetExtension(full)); File.Move(full, to); return to;
    }

    /// <summary>A small copy for the gallery's grid, made once and kept with Winii's other data.</summary>
    public static byte[] Thumb(string full)
    {
        var key = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(full + File.GetLastWriteTimeUtc(full).Ticks)))[..20]; var dir = Path.Combine(Store.Dir, "thumbs"); var small = Path.Combine(dir, key + ".jpg"); if (File.Exists(small)) return File.ReadAllBytes(small);
        BitmapSource b;
        if (IsVideo(full)) try { b = Still(full); } catch (Exception ex) when (ex is IOException or COMException or NotSupportedException or ArgumentException) { b = Drawn(full, 640); }
        else { var p = new BitmapImage(); p.BeginInit(); p.CacheOption = BitmapCacheOption.OnLoad; p.DecodePixelWidth = 640; p.UriSource = new Uri(full); p.EndInit(); p.Freeze(); b = p; }
        var e = new JpegBitmapEncoder { QualityLevel = 84 }; e.Frames.Add(BitmapFrame.Create(b)); using var m = new MemoryStream(); e.Save(m); Directory.CreateDirectory(dir); var bytes = m.ToArray(); try { File.WriteAllBytes(small, bytes); } catch (IOException) { } return bytes;
    }

    /// <summary>A video's picture, made by Windows.</summary>
    static BitmapSource Still(string full)
    {
        var f = Windows.Storage.StorageFile.GetFileFromPathAsync(full).AsTask().GetAwaiter().GetResult(); using var t = f.GetThumbnailAsync(Windows.Storage.FileProperties.ThumbnailMode.SingleItem, 640).AsTask().GetAwaiter().GetResult() ?? throw new IOException("No picture"); if (t.Type == Windows.Storage.FileProperties.ThumbnailType.Icon) throw new IOException("Only an icon");
        var b = new BitmapImage(); b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.StreamSource = t.AsStreamForRead(); b.EndInit(); b.Freeze(); return b;
    }

    /// <summary>A video's picture, made by VLC.</summary>
    static BitmapSource Drawn(string full, int most) { var (dots, w, h) = Vlc.Still(full, most) ?? throw new IOException("No picture"); var b = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgr32, null, dots, w * 4); b.Freeze(); return b; }
    /// <summary>A full-size picture from near a video's start.</summary>
    public static byte[] Frame(string full) { var e = new JpegBitmapEncoder { QualityLevel = 93 }; e.Frames.Add(BitmapFrame.Create(Drawn(full, 1920))); using var m = new MemoryStream(); e.Save(m); return m.ToArray(); }

    /// <summary>Copies the picture itself, ready to paste into a chat or a document.</summary>
    public static void Copy(string full)
    {
        if (IsVideo(full) || TypeOf(full) == ".gif") { Clipboard.SetFileDropList(new() { full }); return; } // as a file, so it still moves
        var b = new BitmapImage(); b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.UriSource = new Uri(full); b.EndInit();
        var d = new DataObject(); d.SetImage(b); d.SetData("PNG", new MemoryStream(File.ReadAllBytes(full))); Clipboard.SetDataObject(d, true);
    }
}
