using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Threading;

namespace Winii;

/// <summary>The small menu that opens over a running game. It's drawn by Windows itself, so it's instant and leaves the game's memory alone.</summary>
public sealed class GameMenu : Window
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint how);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint how);
    [DllImport("user32.dll")] static extern bool GetMonitorInfoW(IntPtr m, ref Info i);
    [StructLayout(LayoutKind.Sequential)] struct Info { public int Size, L, T, R, B, WL, WT, WR, WB; public uint Flags; }

    /// <summary>The colors of the theme in use, sent over by Winii's own page.</summary>
    public record Look(string Panel, string Ink, string Soft, string G1, string G2, string Accent, string AccentInk);
    public static Look Colors = new("#17455f", "#ffffff", "#b9d3e0", "#4a8dff", "#ff6eb4", "#66a3ff", "#0b2233");

    readonly StackPanel _list = new(); readonly TextBlock _title = new(), _note = new(); readonly DispatcherTimer _pads = new(DispatcherPriority.Input) { Interval = TimeSpan.FromMilliseconds(25) };
    readonly List<(Border Box, Action Do, Action<int>? Side)> _items = new(); readonly IntPtr _game; readonly string _name, _info; readonly List<(string Name, string Id)> _chat; int _at, _was = -1; DateTime _again; bool _leaving;
    /// <summary>What was picked: resume, shot, quit or force.</summary>
    public event Action<string>? Picked;

    static Brush Paint(string c, double see = 1) { try { var b = new SolidColorBrush((Color)ColorConverter.ConvertFromString(c)) { Opacity = see }; b.Freeze(); return b; } catch (FormatException) { return Brushes.SteelBlue; } }
    static Color Of(string c) => (Paint(c) as SolidColorBrush)!.Color;

    public GameMenu(IntPtr game, string name, string info, bool stuck = false, List<(string Name, string Id)>? chat = null, bool ask = false)
    {
        (_game, _name, _info, _chat) = (game, name, info, chat ?? new()); Title = "Winii Game Menu"; WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Paint("#000000", .55); Topmost = true; ShowInTaskbar = false; ResizeMode = ResizeMode.NoResize; WindowStartupLocation = WindowStartupLocation.Manual; FontFamily = new FontFamily("Bahnschrift, Segoe UI"); Cursor = Cursors.Arrow; Foreground = Paint(Colors.Ink);
        _title.FontSize = 27; _title.FontWeight = FontWeights.Bold; _title.TextTrimming = TextTrimming.CharacterEllipsis; _note.FontSize = 15; _note.Foreground = Paint(Colors.Soft); _note.TextWrapping = TextWrapping.Wrap; _note.Margin = new Thickness(0, 4, 0, 14);
        var inside = new StackPanel { Children = { _title, _note, _list } };
        var card = new Border { Width = 430, Padding = new Thickness(28, 24, 28, 24), CornerRadius = new CornerRadius(30), Background = Paint(Colors.Panel), BorderBrush = Paint("#ffffff", .6), BorderThickness = new Thickness(1.5), Child = inside, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Effect = new DropShadowEffect { BlurRadius = 40, ShadowDepth = 8, Opacity = .5 } };
        Content = new Viewbox { Child = new Grid { Width = 1280, Height = 720, Children = { card } } }; // the same size on every display, like the rest of Winii
        PreviewKeyDown += Keys; PreviewKeyUp += (_, e) => _held.Remove(e.Key == Key.System ? e.SystemKey : e.Key); foreach (var k in Acts) if ((GetAsyncKeyState(KeyInterop.VirtualKeyFromKey(k)) & 0x8000) != 0) _held.Add(k); _pads.Tick += (_, _) => Read(); Closed += (_, _) => _pads.Stop();
        if (stuck) Ask($"{name} is still open", "It didn't close by itself. Closing it anyway loses anything you haven't saved.", "Keep waiting", "Close it anyway", "force"); else if (ask) Chat(name, info, () => Leave("resume")); else Main();
    }

    public void Open()
    {
        var i = new Info { Size = Marshal.SizeOf<Info>() }; GetMonitorInfoW(MonitorFromWindow(_game, 2), ref i); var me = new WindowInteropHelper(this).EnsureHandle(); SetWindowPos(me, -1, i.L, i.T, i.R - i.L, i.B - i.T, 0x10); Show(); SetWindowPos(me, -1, i.L, i.T, i.R - i.L, i.B - i.T, 0x40);
        // Windows only lets the program in front give the front away, so Winii borrows its place for a moment
        uint front = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero), mine = GetCurrentThreadId(); if (front != mine) AttachThreadInput(mine, front, true); SetForegroundWindow(me); if (front != mine) AttachThreadInput(mine, front, false);
        Activate(); Focus(); _pads.Start();
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_MENUPIC") is { } to) Dispatcher.InvokeAsync(() => { var b = new System.Windows.Media.Imaging.RenderTargetBitmap((int)ActualWidth, (int)ActualHeight, 96, 96, PixelFormats.Pbgra32); b.Render(this); var e = new System.Windows.Media.Imaging.PngBitmapEncoder(); e.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(b)); using var f = System.IO.File.Create(to); e.Save(f); }, DispatcherPriority.ApplicationIdle);
#endif
    }

    void Main()
    {
        _title.Text = _name; _note.Text = _info; Clear(); Item("Resume", () => Leave("resume"));
        if (AudioDevices.Volume() is { } level) Slider(level);
        if (_chat.Count > 0) Item("Chatii", () => Chat("Chatii", "Your game keeps running.", Main));
        Item("Take a screenshot", () => Leave("shot")); Item("Quit game", () => Ask($"Quit {_name}?", "Anything you haven't saved in the game will be lost.", "Keep playing", "Quit", "quit")); Pick(0);
    }
    void Chat(string title, string note, Action back) { _title.Text = title; _note.Text = note; Clear(); foreach (var (name, id) in _chat) Item(name, () => Leave("ct:" + id)); Item("Back", back); Pick(0); }
    void Ask(string title, string note, string no, string yes, string what) { _title.Text = title; _note.Text = note; Clear(); Item(no, () => { if (what == "force") Leave("resume"); else Main(); }); Item(yes, () => Leave(what)); Pick(0); }

    void Clear() { _list.Children.Clear(); _items.Clear(); }
    Border Box(UIElement inside)
    {
        var b = new Border { CornerRadius = new CornerRadius(20), Padding = new Thickness(20, 11, 20, 11), Margin = new Thickness(0, 5, 0, 5), Background = Paint("#ffffff", .1), BorderThickness = new Thickness(3), BorderBrush = Brushes.Transparent, Child = inside }; var n = _items.Count; b.MouseMove += (_, e) => { if (Moved(e) && _at != n) Pick(n); }; return b;
    }
    // A pointer that just happens to rest over the menu doesn't pick anything until it's moved
    Point? _rest; bool Moved(MouseEventArgs e) { var at = e.GetPosition(this); _rest ??= at; return (at - _rest.Value).Length > 4; }
    void Item(string text, Action act) { var b = Box(new TextBlock { Text = text, FontSize = 19, FontWeight = FontWeights.SemiBold }); b.MouseLeftButtonUp += (_, e) => { e.Handled = true; act(); }; _items.Add((b, act, null)); _list.Children.Add(b); }
    void Slider(double level)
    {
        var words = new TextBlock { FontSize = 19, FontWeight = FontWeights.SemiBold }; var bar = new Border { Height = 10, CornerRadius = new CornerRadius(5), Background = Paint("#ffffff", .22), Width = 150 }; var full = new Border { CornerRadius = new CornerRadius(5), HorizontalAlignment = HorizontalAlignment.Left, Background = Paint(Colors.Accent) }; bar.Child = full; bar.VerticalAlignment = VerticalAlignment.Center;
        var row = new DockPanel { Background = Brushes.Transparent }; DockPanel.SetDock(bar, Dock.Right); row.Children.Add(bar); row.Children.Add(words);
        void Put(double v, bool set) { level = Math.Clamp(Math.Round(v * 20) / 20, 0, 1); if (set) AudioDevices.SetVolume(level); words.Text = $"Volume {level * 100:0}%"; full.Width = 150 * level; }
        Put(level, false); var b = Box(row); void Mouse(MouseEventArgs e) => Put(e.GetPosition(bar).X / 150, true); bar.Cursor = Cursors.Hand;
        bar.MouseLeftButtonDown += (_, e) => { bar.CaptureMouse(); Mouse(e); }; bar.MouseMove += (_, e) => { if (bar.IsMouseCaptured) Mouse(e); }; bar.MouseLeftButtonUp += (_, _) => bar.ReleaseMouseCapture();
        _items.Add((b, () => { }, way => Put(level + way * .05, true))); _list.Children.Add(b);
    }
    void Pick(int n)
    {
        if (_items.Count == 0) return; _at = (n + _items.Count) % _items.Count;
        for (var i = 0; i < _items.Count; i++) { _items[i].Box.BorderBrush = i == _at ? new LinearGradientBrush(Of(Colors.G1), Of(Colors.G2), 20) : Brushes.Transparent; _items[i].Box.Background = Paint("#ffffff", i == _at ? .2 : .1); }
    }

    // Windows' own "still held" can't be used: the key that closed one menu is let go over the game, so the next menu would take a new press for the old one
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    readonly HashSet<Key> _held = new(); static readonly Key[] Acts = { Key.Enter, Key.Space, Key.Escape };
    void Keys(object s, KeyEventArgs e)
    {
        e.Handled = true; var k = e.Key == Key.System ? e.SystemKey : e.Key; var fresh = _held.Add(k);
        if (k is Key.Up or Key.W) Pick(_at - 1); else if (k is Key.Down or Key.S) Pick(_at + 1); else if (k is Key.Left or Key.A) _items[_at].Side?.Invoke(-1); else if (k is Key.Right or Key.D) _items[_at].Side?.Invoke(1);
        else if (k is Key.Enter or Key.Space) { if (fresh) _items[_at].Do(); } else if (k == Key.Escape) { if (fresh) Leave("resume"); } else e.Handled = false;
    }
    void Read()
    {
        var now = Pads.Held(); if (_was < 0) { _was = now; return; } var fresh = now & ~_was; _was = now; // whatever opened the menu doesn't count
        const int ways = Pads.Up | Pads.Down | Pads.Left | Pads.Right; if ((fresh & ways) != 0) _again = DateTime.UtcNow.AddMilliseconds(380); else if ((now & ways) != 0 && DateTime.UtcNow > _again) { fresh |= now & ways; _again = DateTime.UtcNow.AddMilliseconds(110); }
        if (_leaving) return; if ((fresh & Pads.Up) != 0) Pick(_at - 1); if ((fresh & Pads.Down) != 0) Pick(_at + 1); if ((fresh & Pads.Left) != 0) _items[_at].Side?.Invoke(-1); if ((fresh & Pads.Right) != 0) _items[_at].Side?.Invoke(1);
        if ((fresh & Pads.B) != 0) { if (_title.Text == "Chatii" && _chat.Count > 0) Main(); else Leave("resume"); } else if ((fresh & Pads.A) != 0) _items[_at].Do();
    }

    /// <summary>Closes once the buttons are let go, so the press that picked something doesn't reach the game too.</summary>
    public async void Leave(string what)
    {
        if (_leaving) return; _leaving = true; for (var i = 0; i < 40 && Pads.Held() != 0; i++) await System.Threading.Tasks.Task.Delay(25);
        OpenWindows.Switch(_game); Close(); Picked?.Invoke(what);
    }
}
