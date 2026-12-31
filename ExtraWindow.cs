using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Wpf;

namespace Winii;

/// <summary>Winii on another display: the plaza, or the top half of dual screen mode. It fills that display and follows it around.</summary>
public sealed class ExtraWindow : Window
{
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint how);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, Each f, IntPtr p);
    delegate bool Each(IntPtr m, IntPtr dc, ref Rect r, IntPtr p);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
    public readonly WebView2 Web = new() { DefaultBackgroundColor = System.Drawing.Color.FromArgb(11, 59, 76) }; public readonly string Role; public bool Allowed;

    public ExtraWindow(string role)
    {
        Role = role; Title = role == "plaza" ? "Winii Plaza" : "Winii Top Screen"; WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize; ShowInTaskbar = false; ShowActivated = false; WindowStartupLocation = WindowStartupLocation.Manual; Background = System.Windows.Media.Brushes.Black; Content = Web;
        Closing += (_, e) => e.Cancel = !Allowed; // closes only with Winii, or from Settings
    }

    /// <summary>Every display's place, in the same measurements this program's windows use.</summary>
    static List<Rect> Places() { var all = new List<Rect>(); EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr d, ref Rect r, IntPtr p) => { all.Add(r); return true; }, IntPtr.Zero); return all; }
    public static Rect? PlaceOf(Display d)
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_DISPLAYS") != null) return new Rect { L = 40 + d.X / 3, T = 40 + d.Y / 3, R = 40 + (d.X + d.W) / 3, B = 40 + (d.Y + d.H) / 3 }; // small windows standing in for whole displays
#endif
        var all = Places(); return all.Count == 0 ? null : all.OrderBy(r => Math.Abs(r.L - d.X) + Math.Abs(r.T - d.Y)).First();
    }
    public static void Move(Window w, Rect r, bool front = false) => SetWindowPos(new WindowInteropHelper(w).EnsureHandle(), IntPtr.Zero, r.L, r.T, r.R - r.L, r.B - r.T, front ? 0x40u : 0x54u);
}
