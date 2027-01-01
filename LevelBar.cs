using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Shapes;
using System.Windows.Threading;

namespace Winii;

/// <summary>A window that only shows something: it never takes the front, and clicks go through it.</summary>
public abstract class Glass : Window
{
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern nint Style(IntPtr h, int which);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] static extern nint SetStyle(IntPtr h, int which, nint to);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint how);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint how);
    [DllImport("user32.dll")] static extern bool GetMonitorInfoW(IntPtr m, ref Info i);
    [StructLayout(LayoutKind.Sequential)] struct Info { public int Size, L, T, R, B, WL, WT, WR, WB; public uint Flags; }
    protected IntPtr Me;

    protected Glass(string title)
    {
        Title = title; WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent; ResizeMode = ResizeMode.NoResize; ShowInTaskbar = false; ShowActivated = false; Focusable = false; IsHitTestVisible = false; Topmost = true;
        WindowStartupLocation = WindowStartupLocation.Manual; Left = Top = -4000; Width = Height = 10; Me = new WindowInteropHelper(this).EnsureHandle(); SetStyle(Me, -20, Style(Me, -20) | 0x08000000 | 0x20 | 0x80);
    }
    protected void Put(int x, int y, int w, int t) => SetWindowPos(Me, -1, MainWindow.Aside ? -9000 : x, y, w, t, 0x10);
    protected static (int L, int T, int R, int B) Front() { var i = new Info { Size = Marshal.SizeOf<Info>() }; GetMonitorInfoW(MonitorFromWindow(GetForegroundWindow(), 1), ref i); return (i.L, i.T, i.R, i.B); }
}

/// <summary>The volume or light level, near the bottom of the display in use, in the colors of Winii's theme.</summary>
public sealed class LevelBar : Glass
{
    const double Long = 300;
    readonly Border _card = new() { CornerRadius = new CornerRadius(31), BorderThickness = new Thickness(1.6), Height = 62, Padding = new Thickness(22, 0, 24, 0), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Effect = new DropShadowEffect { BlurRadius = 22, ShadowDepth = 4, Opacity = .4 } };
    readonly Path _icon = new() { StrokeThickness = 2.1, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round, Width = 24, Height = 24 };
    readonly Border _track = new() { Width = Long, Height = 14, CornerRadius = new CornerRadius(7), Margin = new Thickness(16, 0, 16, 0) }, _fill = new() { Width = 0, Height = 14, CornerRadius = new CornerRadius(7), HorizontalAlignment = HorizontalAlignment.Left };
    readonly TextBlock _say = new() { Width = 40, FontSize = 21, FontWeight = FontWeights.Bold, TextAlignment = TextAlignment.Right, VerticalAlignment = VerticalAlignment.Center }; readonly DispatcherTimer _hide = new() { Interval = TimeSpan.FromSeconds(1.6) };

    public LevelBar() : base("Winii Level")
    {
        FontFamily = new FontFamily("Bahnschrift, Segoe UI"); _track.Child = _fill; _card.Child = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center, Children = { _icon, _track, _say } }; Opacity = 0;
        Content = new Viewbox { Child = new Grid { Width = 520, Height = 110, Children = { _card } } }; _hide.Tick += (_, _) => { _hide.Stop(); var a = new DoubleAnimation(0, TimeSpan.FromMilliseconds(220)); a.Completed += (_, _) => { if (!_hide.IsEnabled) Hide(); }; BeginAnimation(OpacityProperty, a); };
    }

    public void Say(bool sound, double level, bool off = false)
    {
        var c = GameMenu.Colors; Brush B(string s) => (Brush)new BrushConverter().ConvertFromString(s)!; Color C(string s) => (Color)ColorConverter.ConvertFromString(s);
        try { _card.Background = B(c.Panel); _say.Foreground = _icon.Stroke = B(c.Ink); _track.Background = new SolidColorBrush(C(c.Ink)) { Opacity = .16 }; _fill.Background = new LinearGradientBrush(C(c.G1), C(c.G2), 0) { Opacity = off ? .35 : 1 }; _card.BorderBrush = new LinearGradientBrush(C(c.G1), C(c.G2), 0); } catch (FormatException) { }
        _icon.Data = Geometry.Parse(!sound ? "M12 7.500A4.500 4.500 0 1 1 12 16.500A4.500 4.500 0 1 1 12 7.500M12 2V3.500M12 20.500V22M2 12H3.500M20.500 12H22M4.900 4.900L6 6M18 18L19.100 19.100M19.100 4.900L18 6M6 18L4.900 19.100" : "M4 9.500H7.500L12 5.500V18.500L7.500 14.500H4Z" + (off || level <= 0 ? "M16 9.500L21 14.500M21 9.500L16 14.500" : "M15.500 9.500A4 4 0 0 1 15.500 14.500" + (level > .5 ? "M18 6.800A8 8 0 0 1 18 17.200" : "")));
        level = Math.Clamp(level, 0, 1); _say.Text = Math.Round(level * 100).ToString(); _fill.BeginAnimation(WidthProperty, new DoubleAnimation(level <= 0 ? 0 : Math.Max(14, Long * level), TimeSpan.FromMilliseconds(_hide.IsEnabled ? 90 : 0)) { EasingFunction = new QuadraticEase() });
        var f = Front(); var s = (f.B - f.T) / 1080.0; int w = (int)(520 * s), t = (int)(110 * s); Show(); Put((f.L + f.R - w) / 2, f.B - t - (int)(70 * s), w, t); BeginAnimation(OpacityProperty, new DoubleAnimation(1, TimeSpan.FromMilliseconds(90))); _hide.Stop(); _hide.Start();
    }
}

/// <summary>Darkens one display, for the ones whose own light apps can't change. Screenshots and clips don't see it.</summary>
public sealed class Shade : Glass
{
    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint how);
    public Shade() : base("Winii Light")
    {
        Background = Brushes.Black;
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_SEESHADE") != null) return; // so a test can look at it
#endif
        SetWindowDisplayAffinity(Me, 0x11);
    }
    /// <summary>At 0 the picture can still just be made out, so nobody gets stuck.</summary>
    public void Set(Light.Box b, int level) { Opacity = (100 - level) * .0085; Show(); Put(b.L, b.T, b.R - b.L, b.B - b.T); }
}
