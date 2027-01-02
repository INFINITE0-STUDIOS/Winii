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
    /// <summary>Lets this one be clicked. It still never takes the front by itself.</summary>
    protected void Touchable() { SetStyle(Me, -20, Style(Me, -20) & ~(nint)0x20); IsHitTestVisible = true; }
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

/// <summary>A notification in the top right corner of the display in use, for when another app is in front. They take turns, and clicking one opens it in Winii.</summary>
public sealed class NoteCard : Glass
{
    public record Word(string Kind, string Title, string Text, double Seconds, Action? Open);
    readonly Queue<Word> _next = new(); Word? _now; readonly DispatcherTimer _turn = new(); readonly TranslateTransform _slide = new();
    readonly TextBlock _icon = new() { FontSize = 21, Foreground = Brushes.White, FontFamily = new FontFamily("Segoe UI Symbol"), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
    readonly Path _cell = new() { Fill = Brushes.White, Data = Geometry.Parse("M0 0H21V12H0ZM2.500 2.500V9.500H18.500V2.500ZM4 4H8V8H4ZM22.500 3.500H25V8.500H22.500Z"), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
    readonly Border _dot = new() { Width = 42, Height = 42, CornerRadius = new CornerRadius(21), Margin = new Thickness(0, 0, 15, 0), VerticalAlignment = VerticalAlignment.Center };
    readonly TextBlock _title = new() { FontSize = 18, FontWeight = FontWeights.Bold, TextTrimming = TextTrimming.CharacterEllipsis }, _text = new() { FontSize = 15, TextWrapping = TextWrapping.Wrap, TextTrimming = TextTrimming.CharacterEllipsis, MaxHeight = 41 };
    readonly Border _card = new() { Width = 380, CornerRadius = new CornerRadius(26), BorderThickness = new Thickness(1.6), Padding = new Thickness(17, 13, 20, 13), Margin = new Thickness(20, 12, 20, 0), VerticalAlignment = VerticalAlignment.Top, HorizontalAlignment = HorizontalAlignment.Right, Cursor = System.Windows.Input.Cursors.Hand, Effect = new DropShadowEffect { BlurRadius = 20, ShadowDepth = 4, Opacity = .4 } };
    /// <summary>How far down to start, in thousandths of the display's height, so the call overlay isn't covered.</summary>
    public Func<int> Below = () => 0;

    public NoteCard() : base("Winii Notification")
    {
        FontFamily = new FontFamily("Bahnschrift, Segoe UI"); Touchable(); _dot.Child = new Grid { Children = { _icon, _cell } }; var words = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { _title, _text } }; var row = new DockPanel(); DockPanel.SetDock(_dot, Dock.Left); row.Children.Add(_dot); row.Children.Add(words);
        _card.Child = row; _card.RenderTransform = _slide; Content = new Viewbox { Child = new Grid { Width = 420, Height = 130, ClipToBounds = true, Children = { _card } } }; _turn.Tick += (_, _) => Leave();
        HwndSource.FromHwnd(Me)?.AddHook((IntPtr _, int what, IntPtr _, IntPtr _, ref bool _) => { if (what == 0x202 && _now?.Open is { } go) { Leave(); _now = _now with { Open = null }; go(); } return IntPtr.Zero; }); // the see-through part around the card isn't clickable
    }
    public void Say(Word w) { if (w.Open == null && (_now?.Title == w.Title || _next.Any(n => n.Title == w.Title))) return; _next.Enqueue(w); if (_now == null) Turn(); }
    void Turn()
    {
        if (!_next.TryDequeue(out _now)) { Hide(); return; } var c = GameMenu.Colors; Brush B(string s) => (Brush)new BrushConverter().ConvertFromString(s)!; Color C(string s) => (Color)ColorConverter.ConvertFromString(s);
        try { _card.Background = B(c.Panel); _title.Foreground = B(c.Ink); _text.Foreground = B(c.Soft); _dot.Background = new LinearGradientBrush(C(c.G1), C(c.G2), 45); _card.BorderBrush = new LinearGradientBrush(C(c.G1), C(c.G2), 0); } catch (FormatException) { }
        _title.Text = _now.Title; _text.Text = _now.Text; _text.Visibility = _now.Text == "" ? Visibility.Collapsed : Visibility.Visible; _cell.Visibility = _now.Kind == "battery" ? Visibility.Visible : Visibility.Collapsed;
        _icon.Text = _now.Kind switch { "battery" => "", "achievement" => "★", "download" => "↓", "message" or "chatii" => "✉", "missed" => "☎", "event" => "◷", "update" => "↑", "done" => "✓", _ => "!" };
        var f = Front(); var s = (f.B - f.T) / 1080.0; int w = (int)(420 * s), t = (int)(130 * s); Show(); Put(f.R - w, f.T + (int)(8 * s) + (int)(Below() * (f.B - f.T) / 1000.0), w, t);
        _slide.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(420, 0, TimeSpan.FromMilliseconds(320)) { EasingFunction = new CubicEase() }); _turn.Interval = TimeSpan.FromSeconds(_now.Seconds); _turn.Stop(); _turn.Start();
    }
    void Leave() { _turn.Stop(); var a = new DoubleAnimation(420, TimeSpan.FromMilliseconds(260)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseIn } }; a.Completed += (_, _) => Turn(); _slide.BeginAnimation(TranslateTransform.XProperty, a); }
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
