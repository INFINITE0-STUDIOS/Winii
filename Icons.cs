using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;

namespace Winii;

/// <summary>Turns a program or shortcut into a large PNG icon, using the picture Explorer shows for it.</summary>
public static class Icons
{
    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr hbitmap); }

    [StructLayout(LayoutKind.Sequential)] struct SIZE { public int W, H; }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr ctx, in Guid iid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory item);

    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

    public static string Png(string file)
    {
        var key = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(file + (file.StartsWith("shell:") ? "" : File.GetLastWriteTimeUtc(file).Ticks))))[..16];
        var dir = Path.Combine(Store.Dir, "icons");
        var png = Path.Combine(dir, key + ".png");
        if (File.Exists(png)) return png;
        Directory.CreateDirectory(dir);
        SHCreateItemFromParsingName(file, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out var item);
        const int iconOnly = 4;
        Marshal.ThrowExceptionForHR(item.GetImage(new SIZE { W = 256, H = 256 }, iconOnly, out var hbmp));
        try
        {
            var src = Imaging.CreateBitmapSourceFromHBitmap(hbmp, IntPtr.Zero, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
            var enc = new PngBitmapEncoder();
            enc.Frames.Add(BitmapFrame.Create(src));
            // Under another name until it's whole, so a half-written one is never shown
            var part = $"{png}.{Guid.NewGuid():N}.part"; using (var o = File.Create(part)) enc.Save(o);
            try { File.Move(part, png, true); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException && File.Exists(png)) { File.Delete(part); }
        }
        finally { DeleteObject(hbmp); }
        return png;
    }
}
