using System.Runtime.InteropServices;
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace Winii;

/// <summary>Hosts the interface in WebView2 and answers the commands it sends.</summary>
public partial class MainWindow : Window
{
    const string Origin = "https://winii.example/";
    static readonly string UiDir = Path.Combine(AppContext.BaseDirectory, "ui") + Path.DirectorySeparatorChar;

    static readonly string MusicDir = Path.Combine(AppContext.BaseDirectory, "music");

    readonly Store _store = Store.Load();
    Dictionary<string, Game> _games = new();
    CoreWebView2Environment? _env;
    readonly PlayTimer _timer, _held; // play time, and when a game closes
    readonly ArtSite _site = new();
    readonly HashSet<string> _offered = new(); // pictures shown in the art picker
    readonly RetroSite _retro = new();
    readonly SteamLibrary _library = new();
    readonly System.Windows.Threading.DispatcherTimer _watch = new() { Interval = TimeSpan.FromSeconds(4) }; // downloads
    readonly System.Windows.Threading.DispatcherTimer _windows = new() { Interval = TimeSpan.FromSeconds(2) }; bool _previews, _looking; List<OpenWindow> _open = new();
    List<Download> _queue = new(); HashSet<string>? _installed; bool _watching;
    readonly DiscordLink _discord = new();
    readonly Spotify _spotify = new(); Media _media = null!; object? _playing; Listener _listener = null!; string _heard = "";
    DiscordFriends _friends = null!;
    readonly DateTimeOffset _opened = DateTimeOffset.Now;
    string? _emulating; // the emulator game running now
    readonly HashSet<string> _played = new(); // emulator games started since Winii opened
    bool _filling, _scanning, _checking;
    bool _full;

    /// <summary>A test copy that stays off the screen and never takes the front.</summary>
    public static readonly bool Aside =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_ASIDE") != null;
#else
        false;
#endif
    public MainWindow()
    {
        RetroShop.Own = _store.ShopEmulators;
        InitializeComponent();
#if DEBUG
        if (Aside) { WindowStartupLocation = WindowStartupLocation.Manual; Left = -20000; Top = 0; ShowActivated = false; ShowInTaskbar = false; }
#endif
        _site.Key = ArtSite.Unlock(_store.ArtKey);
        (_retro.User, _retro.Key) = (_store.RetroUser, ArtSite.Unlock(_store.RetroKey));
        _timer = new PlayTimer((id, seconds) => { _store.Meta(id).Seconds += seconds; SaveAndSend(); });
        _held = new PlayTimer((_, _) => { }, id => { Send(new { type = "gameEnded", id }); GameOver(id); });
        Directory.CreateDirectory(MusicDir);
        Root.SizeChanged += (_, _) => PlaceStore();
        _discord.Secret = ArtSite.Unlock(_store.DiscordSecret); _discord.Refresh = ArtSite.Unlock(_store.DiscordRefresh);
        _discord.RefreshChanged = token => Dispatcher.InvokeAsync(() => { _store.DiscordRefresh = token == null ? null : ArtSite.Lock(token); _store.Save(); });
        _library.Key = ArtSite.Unlock(_store.SteamKey);
        _watch.Tick += async (_, _) => await WatchDownloads();
        _windows.Tick += async (_, _) => await LookAtWindows();
        _spotify.App = _store.SpotifyApp; _spotify.Refresh = ArtSite.Unlock(_store.SpotifyRefresh); _spotify.Front = () => Activate();
        _spotify.RefreshChanged = token => Dispatcher.InvokeAsync(() => { _store.SpotifyRefresh = token == null ? null : ArtSite.Lock(token); SaveAndSend(); });
        _media = new Media(now => Dispatcher.InvokeAsync(() => { _playing = now; Send(new { type = "playing", now }); Hear(); }));
        _listener = new Listener((bpm, ago) => Dispatcher.InvokeAsync(() => Send(new { type = "beat", bpm, ago })));
        _friends = NewFriends();
        Browsing();
        _discord.Start(_store.DiscordApp); StartChatii();
        SourceInitialized += (_, _) =>
        {
            var me = new System.Windows.Interop.WindowInteropHelper(this).Handle; System.Windows.Interop.HwndSource.FromHwnd(me)!.AddHook((IntPtr h, int what, IntPtr a, IntPtr b, ref bool done) => { if (what == 0x312 && a == 77) { done = true; _ = PressShot(); } if (what == 0x312 && a == 78) { done = true; OpenGameMenu(); } if (what == 0x312 && a >= 200 && a < 224) { done = true; VolumePressed((int)a); } return IntPtr.Zero; });
            if (Aside) CtOverlay.Still(me); else _keyTaken = !Gallery.RegisterHotKey(me, 77, 0x4001, 0xC0); // Alt + `, everywhere in Windows, once per press
        };
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += (_, _) => Dispatcher.InvokeAsync(async () => { await Task.Delay(700); await PlaceWindows(); Shadow(); if (_env != null) SendDisplays(); });
        Closed += (_, _) => { foreach (var x in _extras.Values.ToList()) { x.Allowed = true; x.Close(); } _bt?.Stop(); _speed?.Cancel(); _discord.Start(null); _friends.Dispose(); PartyEnd(); VlcCloseFor(null); _clips?.Stop(); _ctOver?.Close(); LightEnd(); _ct.Dispose(); };
        if (_store.Settings["fullscreen"]?.GetValue<bool>() == true) SetFullscreen(true);
        Loaded += async (_, _) =>
        {
            try { await StartWeb(); }
            catch (Exception ex)
            {
                MessageBox.Show("Winii couldn't start its display engine (Microsoft Edge WebView2).\n\n" + ex.Message, "Winii");
                Close();
            }
        };
        Activated += (_, _) => { Web.Focus(); _live = true; Send(new { type = "active", on = true }); Hear(); _windows.Start(); _ = LookAtWindows(); if (_games.Count > 0 && SteamHours.Refresh()) SendState(); _ = CheckAchievements(1, 7); if (_emulating == null) Browsing(); };
        Deactivated += (_, _) => Dispatcher.InvokeAsync(CheckAway, System.Windows.Threading.DispatcherPriority.Background);
    }

    async Task StartWeb()
    {
        var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
        _env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Store.Dir, "webview"), options);
        await Prepare(Web, "main"); Web.Focus();
    }

    async Task Prepare(Microsoft.Web.WebView2.Wpf.WebView2 view, string role)
    {
        await view.EnsureCoreWebView2Async(_env);
        var core = view.CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += Serve;
        core.NavigationStarting += (_, e) => e.Cancel = !e.Uri.StartsWith(Origin);
        core.NewWindowRequested += (_, e) => { if (role == "main") _ = CtNewWindow(e); else e.Handled = true; };
        core.PermissionRequested += (_, e) => { if (role == "main" && e.Uri.StartsWith(Origin) && e.PermissionKind is CoreWebView2PermissionKind.Microphone or CoreWebView2PermissionKind.Camera) e.State = CoreWebView2PermissionState.Allow; }; // only asked for when a Chatii call starts
        if (role == "main") core.ContainsFullScreenElementChanged += (_, _) => FilmFull(core.ContainsFullScreenElement);
        core.WebMessageReceived += (_, e) =>
        {
            var message = JsonNode.Parse(e.WebMessageAsJson)!.AsObject();
            // Handled after this event returns: a file picker opened inside it would block every later message.
            Dispatcher.InvokeAsync(async () =>
            {
                _from.Value = role;
                try { await Handle(message); }
                catch (Exception ex) { Toast(ex.Message, true); }
            });
        };
        core.Navigate(Origin + "index.html" + (role == "main" ? "" : "?role=" + role));
    }

    // Winii can be on more than one display. Answers go back to the window that asked; news goes to all of them
    readonly AsyncLocal<string?> _from = new(); readonly Dictionary<string, ExtraWindow> _extras = new();
    static readonly HashSet<string> News = new() { "state", "programs", "playing", "active", "downloads", "gameClosed", "windows", "beat" };
    void Send(object message)
    {
        var json = JsonSerializer.Serialize(message, Store.Json); var type = message.GetType().GetProperty("type")?.GetValue(message) as string ?? "";
        if (News.Contains(type)) { Web.CoreWebView2?.PostWebMessageAsJson(json); foreach (var x in _extras.Values) x.Web.CoreWebView2?.PostWebMessageAsJson(json); }
        else SendTo(_from.Value is { } who && _extras.ContainsKey(who) ? who : "main", json);
    }
    void SendTo(string role, string json) { if (role == "main") Web.CoreWebView2?.PostWebMessageAsJson(json); else if (_extras.TryGetValue(role, out var x)) x.Web.CoreWebView2?.PostWebMessageAsJson(json); }

    void Toast(string text, bool error = false) => Send(new { type = "toast", text, error });

    // ---------- files for the interface: its own pages, plus artwork of known games only ----------

    // Made away from the window's own thread, so scrolling stays smooth
    async Task SendThumb(CoreWebView2WebResourceRequestedEventArgs e, string photo, bool whole = false)
    {
        using var wait = e.GetDeferral();
        try { var small = await Task.Run(() => whole ? Gallery.Frame(photo) : Gallery.Thumb(photo)); e.Response = _env!.CreateWebResourceResponse(new MemoryStream(small), 200, "OK", "Content-Type: image/jpeg\nCache-Control: max-age=86400"); }
        catch (Exception ex) { Debug.WriteLine(ex); e.Response = _env!.CreateWebResourceResponse(null, 404, "Not found", ""); }
        wait.Complete();
    }

    void Serve(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        string? file = null;
        try
        {
            var path = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
            var parts = path.Split('/');
            if (parts[0] == "art" && parts.Length == 3)
            {
                if (_games.TryGetValue(Uri.UnescapeDataString(parts[1]), out var g) && g.Art.TryGetValue(parts[2], out var art))
                    file = parts[2] == "icon" && !art.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? Icons.Png(art) : art;
            }
            else if (path == "playing") { if (_media.Cover is { } cover) e.Response = Web.CoreWebView2.Environment.CreateWebResourceResponse(new MemoryStream(cover), 200, "OK", "Content-Type: image/png\r\nCache-Control: max-age=3600"); return; }
            else if (parts[0] == "window" && long.TryParse(parts[^1], out var shown))
            {
                if (parts.Length == 3) { if (_open.FirstOrDefault(o => o.Handle == (nint)shown)?.Exe is { } exe) file = Icons.Png(exe); }
                else if (OpenWindows.Picture((nint)shown) is { } shot) { e.Response = _env!.CreateWebResourceResponse(new MemoryStream(shot), 200, "OK", "Content-Type: image/jpeg\nCache-Control: no-store"); return; }
            }
            else if (parts[0] == "browser" && int.TryParse(parts[^1], out var nth) && nth >= 0 && nth < _browsers.Count) file = Icons.Png(_browsers[nth].Exe);
            else if (parts[0] == "photo" && parts.Length == 3 && Gallery.Find(Uri.UnescapeDataString(parts[2])) is { } photo) { if (parts[1] == "full") { ServeFile(e, photo); return; } else if (parts[1] == "frame") { _ = SendThumb(e, photo, true); return; } else { _ = SendThumb(e, photo); return; } }
            else if (parts[0] == "chatii") { if (CtServe(e, parts)) return; }
            else if (parts[0] == "widget" && parts.Length == 2) file = WidgetFile(Uri.UnescapeDataString(parts[1]));
            else if (parts[0] == "music" && parts.Length == 2) file = SongFile(Uri.UnescapeDataString(parts[1]));
            else
            {
                var full = Path.GetFullPath(Path.Combine(UiDir, Uri.UnescapeDataString(path)));
                if (full.StartsWith(UiDir, StringComparison.OrdinalIgnoreCase)) file = full;
            }
            if (file != null && File.Exists(file))
            {
                var type = Path.GetExtension(file).ToLowerInvariant() switch
                {
                    ".html" => "text/html; charset=utf-8", ".css" => "text/css; charset=utf-8",
                    ".js" => "text/javascript; charset=utf-8", ".png" => "image/png",
                    ".jpg" or ".jpeg" => "image/jpeg", ".webp" => "image/webp", ".gif" => "image/gif", ".bmp" => "image/bmp", _ => "application/octet-stream"
                };
                e.Response = _env!.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(file)), 200, "OK",
                    $"Content-Type: {type}\nCache-Control: no-cache");
                return;
            }
        }
        catch (Exception ex) { Debug.WriteLine(ex); }
        e.Response = _env!.CreateWebResourceResponse(null, 404, "Not found", "");
    }

    // ---------- the user's own background music, kept in the music folder ----------
    static readonly string[] SongTypes = { ".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac", ".opus" };
    const string OwnMusic = "winii"; // the music Winii makes itself, which isn't a file
    static bool IsSong(string f) => SongTypes.Contains(Path.GetExtension(f).ToLowerInvariant());
    static string? SongFile(string name) => name == Path.GetFileName(name) && IsSong(name) && Path.Combine(MusicDir, name) is var full && File.Exists(full) ? full : null;
    /// <summary>In the order the user put them, with new ones at the end.</summary>
    List<string> Songs()
    {
        var order = (_store.Settings["songOrder"] as JsonArray)?.Select(x => x!.ToString()).ToList() ?? new();
        var files = Directory.Exists(MusicDir) ? Directory.EnumerateFiles(MusicDir).Select(f => Path.GetFileName(f)).Where(IsSong) : Enumerable.Empty<string>();
        return files.Append(OwnMusic).OrderBy(f => order.IndexOf(f) is >= 0 and var at ? at : f == OwnMusic ? -1 : int.MaxValue).ThenBy(f => f, StringComparer.CurrentCultureIgnoreCase).ToList();
    }
    async Task SongsDo(string op, JsonObject m)
    {
        if (op == "add")
        {
            var d = new OpenFileDialog { Title = "Add music", Filter = "Music|" + string.Join(";", SongTypes.Select(t => "*" + t)), Multiselect = true }; if (d.ShowDialog(this) != true) return; await AddSongs(d.FileNames); return;
        }
        if (op == "remove" && SongFile(m["file"]?.ToString() ?? "") is { } gone) Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(gone, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
        if (op == "order") _store.Settings["songOrder"] = new JsonArray((m["files"] as JsonArray ?? new()).Select(f => (JsonNode)f!.ToString()).ToArray());
#if DEBUG
        if (op == "test") { await AddSongs((m["files"] as JsonArray)!.Select(f => f!.ToString()).ToArray()); return; }
#endif
        SaveAndSend();
    }
    async Task AddSongs(string[] files)
    {
        var order = Songs(); Directory.CreateDirectory(MusicDir); var from = files.Where(IsSong).Where(f => !string.Equals(Path.GetDirectoryName(Path.GetFullPath(f)), Path.GetFullPath(MusicDir).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)).ToList();
        foreach (var f in from)
        {
            var name = Path.GetFileName(f); for (var i = 2; File.Exists(Path.Combine(MusicDir, name)); i++) name = $"{Path.GetFileNameWithoutExtension(f)} ({i}){Path.GetExtension(f)}";
            await Task.Run(() => File.Copy(f, Path.Combine(MusicDir, name))); order.Add(name);
        }
        _store.Settings["songOrder"] = new JsonArray(order.Select(f => (JsonNode)f).ToArray()); SaveAndSend(); if (from.Count > 0) Toast(from.Count == 1 ? "Song added" : $"{from.Count} songs added");
    }

    // ---------- commands ----------

    async Task Handle(JsonObject m)
    {
        string S(string k) => m[k]?.GetValue<string>() ?? "";
        switch (S("cmd"))
        {
            case "ready" when _from.Value is "plaza" or "top": SendState(); Send(new { type = "active", on = _live }); Send(new { type = "playing", now = _playing }); break;
            case "ready": _ = LinkWatch(); _ = ChargeWatch(); LightStart(); await Rescan(); Remind(); Send(new { type = "active", on = IsActive }); Send(new { type = "playing", now = _playing }); if (_playing == null) _ = _media.Start(); _ = CheckAchievements(4); _ = Friends("open", "", ""); _ = RefreshLibrary(); _watch.Start(); await PlaceWindows(); break;
            case "rescan":
                PcApps.Forget();
                foreach (var tried in _store.Metas.Values) tried.ArtTried = tried.LogoTried = tried.BannerTried = false;
                await Rescan(); Toast($"Found {_games.Values.Count(g => g.Installed)} apps"); _ = RefreshLibrary(); break;
            case "launch": Launch(S("id")); break;
            case "fav": _store.Meta(S("id")).Fav ^= true; SaveAndSend(); break;
            case "hide": _store.Meta(S("id")).Hidden ^= true; SaveAndSend(); break;
            case "setting":
                _store.Settings[S("key")] = m["value"]?.DeepClone();
                if (S("key") == "fullscreen") SetFullscreen(m["value"]!.GetValue<bool>());
                SaveAndSend(); if (S("key") is "dnd" or "ctInvisible") _ = CtHere(true); if (S("key") is "clips" or "clipMic") ClipsCheck(true); if (S("key") == "bars") VolumeKeys();
                break;
            case "addGame": await AddGame(); break;
            case "removeGame":
                _store.Custom.RemoveAll(c => c.Id == S("id"));
                DeleteCopy(_store.Meta(S("id")).Art); DeleteCopy(_store.Meta(S("id")).Logo); DeleteCopy(_store.Meta(S("id")).TopLogo); DeleteCopy(_store.Meta(S("id")).Banner);
                _store.Metas.Remove(S("id"));
                _store.Groups.ForEach(x => x.Games.Remove(S("id")));
                _store.Save(); await Rescan();
                break;
            case "setArt":
                if (PickFile("Choose box art", Pictures) is { } box)
                {
                    var old = _store.Meta(S("id")).Art;
                    _store.Meta(S("id")).Art = CopyArt(box); DeleteCopy(old);
                    _store.Save(); await Rescan();
                }
                break;
            case "setLogo":
                if (PickFile("Choose a logo", Pictures) is { } logo)
                {
                    var old = _store.Meta(S("id")).Logo;
                    _store.Meta(S("id")).Logo = CopyArt(logo); DeleteCopy(old);
                    _store.Save(); await Rescan();
                }
                break;
            case "resetArt":
                var own = _store.Meta(S("id"));
                var (oldArt, oldLogo, oldTop, oldBanner) = (own.Art, own.Logo, own.TopLogo, own.Banner);
                own.Banner = own.Art = own.Logo = own.TopLogo = null; own.NoAutoArt = true;
                _store.Save();
                DeleteCopy(oldArt); DeleteCopy(oldLogo); DeleteCopy(oldTop); DeleteCopy(oldBanner);
                await Rescan();
                break;
            case "setBanner":
                if (PickFile("Choose a banner", Pictures) is { } wide)
                {
                    var old = _store.Meta(S("id")).Banner;
                    _store.Meta(S("id")).Banner = CopyArt(wide); DeleteCopy(old);
                    _store.Save(); await Rescan();
                }
                break;
            case "rename":
                var named = _store.Meta(S("id"));
                named.Name = S("name").Trim() is { Length: > 0 } typed ? typed : null; // blank goes back to the original
                named.ArtTried = named.LogoTried = named.BannerTried = false; // the new name may find art the old one didn't
                Send(new { type = "renamed" });
                _store.Save(); await Rescan();
                break;
            case "saveKey":
                var key = S("key").Trim();
                if (key == "") throw new Exception("Paste your key first");
                if (key.Any(c => c <= ' ' || c > '~')) throw new Exception("That doesn't look like a SteamGridDB key");
                await _site.Check(key);
                _site.Key = key; _store.ArtKey = ArtSite.Lock(key);
                Send(new { type = "keySaved" });
                SaveAndSend(); Toast("Connected to SteamGridDB");
                _ = FillMissingArt();
                break;
            case "achievements":
                if (!_games.TryGetValue(S("id"), out var ag)) break;
                try { Send(new { type = "achievements", id = ag.Id, list = await ReadAchievements(ag) }); }
                catch (ArtSiteException ex) { Send(new { type = "achievements", id = ag.Id, error = ex.Message }); }
                break;
            case "saveRetro":
                string who = S("user").Trim(), rk = S("key").Trim();
                if (who == "") throw new Exception("Type your RetroAchievements username first");
                if (rk == "") throw new Exception("Paste your web API key first");
                await _retro.Check(who, rk);
                (_retro.User, _retro.Key) = (who, rk); (_store.RetroUser, _store.RetroKey) = (who, ArtSite.Lock(rk));
                Send(new { type = "keySaved" });
                SaveAndSend(); Toast("Connected to RetroAchievements");
                break;
            case "removeRetro": _retro.User = _retro.Key = _store.RetroUser = _store.RetroKey = null; SaveAndSend(); break;
            case "openRetro": Process.Start(new ProcessStartInfo("https://retroachievements.org/controlpanel.php") { UseShellExecute = true }); break;
            case "friends": await Friends(S("op"), S("id"), S("text")); break;
            case "discord": await Discord(S("op"), S("id")); break;
            case "chatii": await CtDo(S("op"), m); break;
            case "player":
                if (S("what") == "seek")
                {
                    var to = (double?)m["at"] ?? 0; var began = Stopwatch.StartNew(); if (await _media.Seek(to)) break;
                    try { if (_spotify.Refresh == null) throw new ArtSiteException("Connect Spotify in Winii to skip around in songs"); await _spotify.Do("seek", new JsonObject { ["at"] = to + (_media.Playing ? began.Elapsed.TotalSeconds : 0) }, () => null); }
                    catch (ArtSiteException ex) { Toast(ex.Message, true); _media.Remember(null, null); } break;
                }
                if (S("what") is not ("shuffle" or "loop")) { await _media.Do(S("what")); break; }
                var turn = S("to");
                if (await _media.Set(S("what"), turn)) break;
                try
                {
                    if (_spotify.Refresh == null) throw new ArtSiteException("Connect Spotify in Winii to use that button");
                    await _spotify.Do("mode", new JsonObject { ["what"] = S("what"), ["to"] = turn }, () => null); _media.Remember(S("what") == "shuffle" ? turn == "on" : null, S("what") == "loop" ? turn : null);
                }
                catch (ArtSiteException ex) { Toast(ex.Message, true); _media.Remember(null, null); }
                break;
            case "lyrics": var song = S("title") + "\n" + S("artist"); Send(new { type = "lyrics", song, data = await Lyrics.Find(S("title"), S("artist"), S("album"), (double?)m["length"] ?? 0) }); break;
            case "previews": _previews = (bool?)m["on"] == true; if (_previews) await LookAtWindows(); break;
            case "switchTo": if (!long.TryParse(S("id"), out var window) || _open.All(o => o.Handle != (nint)window) || !OpenWindows.Switch((nint)window)) { Toast("That one isn't open anymore", true); await LookAtWindows(); } break;
            case "closeWindow":
                if (!long.TryParse(S("id"), out var closing) || _open.FirstOrDefault(o => o.Handle == (nint)closing) is not { } it) break;
                if (!OpenWindows.Close(it.Handle)) { Toast("Windows didn't let Winii close that one", true); break; }
                for (var i = 0; i < 5; i++) { await Task.Delay(300); await LookAtWindows(); if (_open.All(o => o.Handle != it.Handle)) break; }
                if (_open.Any(o => o.Handle == it.Handle)) Toast("It's still open. It may be asking you something"); break;
            case "browsers": _browsers = await Task.Run(Browsers.All); SendBrowsers(); break;
            case "browser":
                _browsers = await Task.Run(Browsers.All);
                if (_browsers.FirstOrDefault(b => b.Id == _store.Settings["browser"]?["id"]?.ToString()) is not { } surf) { SendBrowsers(); break; } // not chosen yet, or it was uninstalled
                // Its newest window comes forward if it's already open; Windows lists them front to back
                var there = (await Task.Run(OpenWindows.List)).FirstOrDefault(o => surf.Exe.Equals(o.Exe, StringComparison.OrdinalIgnoreCase));
#if DEBUG
                Toast($"Practice only: {(there == null ? "open" : "switch to")} {surf.Exe}"); // test builds don't open anything
#else
                if (there != null && OpenWindows.Switch(there.Handle)) break;
                Process.Start(new ProcessStartInfo(surf.Exe) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(surf.Exe) });
#endif
                break;
            case "photos": SendPhotos(); Vlc.Warm(); break;
            case "songs": await SongsDo(S("op"), m); break;
            case "event": EventDo(S("op"), m); break;
            case "weather": await WeatherDo(S("op"), m); break;
            case "pad": await PadDo(S("op"), S("file"), m); break;
            case "addVideos": await AddFiles(true); break;
            case "addPictures": await AddFiles(false); break;
            case "captions": await CaptionsDo(S("op"), S("file")); break;
            case "vlc": await VlcDo(S("op"), S("id"), m); break;
            case "editStop": _editing?.Cancel(); break;
            case "photo": await PhotoDo(S("op"), S("file"), m); break;
            case "widget": WidgetDo(S("op"), m); break;
            case "relay": SendTo(S("to"), new JsonObject { ["type"] = "relay", ["data"] = m["data"]?.DeepClone() }.ToJsonString()); break;
            case "net": await Net(S("op"), m); break;
            case "light": await DoLight(S("op"), m); break;
            case "battery": if (S("op") == "saver") await ChargeSaver(m["on"]!.GetValue<bool>()); else await SendCharge(); break;
            case "bt": await Bt(S("op"), m); break;
            case "audio": if (S("id") != "") { Practice(() => AudioDevices.Use(S("id"))); await Task.Delay(150); } SendAudio(); break;
            case "displays": await Screens(S("op"), m); break;
            case "spotifyApp":
                var client = S("app").Trim(); if (client.Length != 32 || !client.All(char.IsAsciiLetterOrDigit)) throw new Exception("The Client ID is the 32 letters and numbers on your app's page");
                if (client != _store.SpotifyApp) { _spotify.SignOut(); _store.SpotifyRefresh = null; }
                _spotify.App = _store.SpotifyApp = client; SaveAndSend();
                await _spotify.SignIn(Open); Activate(); Toast("Spotify is connected"); break;
            case "spotifyOut": _spotify.SignOut(); _store.SpotifyRefresh = null; SaveAndSend(); break;
            case "spotifySite": Open("https://developer.spotify.com/dashboard"); break;
            case "spotifyOrder": _store.SpotifyOrder = m["order"]!.Deserialize<List<string>>(Store.Json)!; _store.Save(); break;
            case "copyText": if (S("text") is { Length: < 500 } copied) { try { Clipboard.SetText(copied); Toast("Copied"); } catch (System.Runtime.InteropServices.COMException) { Toast("Windows couldn't copy that. Try again", true); } } break;
            case "spotify":
                try { Send(new { type = "spotify", id = m["id"], data = await _spotify.Do(S("op"), m, () => PickFile("Choose a picture", "Pictures|*.png;*.jpg;*.jpeg;*.webp;*.bmp")) }); }
                catch (Exception ex) { Send(new { type = "spotify", id = m["id"], error = ex.Message }); } // always answered, or the page would wait forever
                break;
            case "saveDiscord":
                var app = S("app").Trim(); var secret = S("secret").Trim();
                if (app.Length is < 15 or > 22 || !app.All(char.IsAsciiDigit)) throw new Exception("The application ID is the long number on your app's page");
                if (app != _store.DiscordApp) { _discord.Refresh = null; _discord.Secret = null; _store.DiscordRefresh = _store.DiscordSecret = _store.DiscordFriends = null; _friends.Dispose(); _friends = NewFriends(); }
                if (secret != "") { _discord.Secret = secret; _store.DiscordSecret = ArtSite.Lock(secret); }
                _store.DiscordApp = app; _discord.Start(app);
                Send(new { type = "keySaved" });
                SaveAndSend(); Toast("Discord settings saved");
                break;
            case "removeDiscord":
                _discord.Start(null); _discord.Secret = _discord.Refresh = null;
                _store.DiscordApp = _store.DiscordSecret = _store.DiscordRefresh = _store.DiscordFriends = null; _friends.Dispose(); _friends = NewFriends(); SaveAndSend();
                break;
            case "openDiscordSite": Process.Start(new ProcessStartInfo("https://discord.com/developers/applications") { UseShellExecute = true }); break;
            case "missed": Notify("missed", "Missed call", S("name"), S("id")); break;
            case "noteOver": NoteOver(S("id"), S("text"), (bool?)m["error"] == true); break;
            case "notesSeen": foreach (var n1 in _store.Notes) n1.Seen = true; SaveAndSend(); break;
            case "dismiss": _store.Notes.RemoveAll(x => x.Id == S("id")); SaveAndSend(); break;
            case "install": if (_games.TryGetValue(S("id"), out var want) && !want.Installed) Open(want.Target); break;
            case "menuLook": if (m["look"].Deserialize<GameMenu.Look>(Store.Json) is { } look) GameMenu.Colors = look; break;
            case "transferOut": await TransferOut(S("password")); break;
            case "transferPick": TransferPick(); break;
            case "transferIn": await TransferIn(m["password"]?.GetValue<string>()); break;
            case "gamepads": SendGamepads(); break;
            case "holiday": // once a day, however often Winii is opened
                if (_store.Settings["holidayTold"]?.ToString() == S("date")) break; _store.Settings["holidayTold"] = S("date"); _store.Save();
                foreach (var x in m["list"]!.AsArray()) Notify("event", x!["title"]!.ToString(), x["text"]!.ToString(), x["id"]!.ToString()); break;
            case "wiiListen": if (m["on"]?.GetValue<bool>() == true) _ = HearWii(true); else _wiiStop?.Cancel(); break;
            case "saves": SendSaves(S("id")); break;
            case "saveFolder":
                string? keep = null;
#if DEBUG
                keep = Environment.GetEnvironmentVariable("WINII_PICK");
#endif
                if (keep == null) { var pickTo = new OpenFolderDialog { Title = "Choose where to keep save backups" }; if (pickTo.ShowDialog(this) == true) keep = pickTo.FolderName; }
                if (keep != null) { Directory.CreateDirectory(keep); _store.Settings["saveFolder"] = keep; SaveAndSend(); Toast("Winii will back up your saves there after you play"); }
                break;
            case "openSaves": if (SaveFolder is { } kept) { if (!Directory.Exists(kept)) throw new Exception("That folder isn't there right now"); HandTo(kept); } break;
            case "stopSaves": _store.Settings.Remove("saveFolder"); SaveAndSend(); break;
            case "restoreSave": await RestoreSave(S("id"), m["when"]!.GetValue<long>()); break;
            case "openProgram":
                if (_programs.Find(x => x.Id == S("id")) is { } start) { if (start.Exe == null) Launch(start.App!); else if (File.Exists(start.Exe)) HandTo(start.Exe); else throw new Exception($"{start.Name} isn't there anymore"); }
                break;
            case "showProgram":
                if (_programs.Find(x => x.Id == S("id")) is { Exe: not null } show) { if (!File.Exists(show.Exe)) throw new Exception($"{show.Name} isn't there anymore"); HandTo("explorer.exe", args: $"/select,\"{show.Exe}\""); }
                break;
            case "openRoms":
                if (_store.Systems.Find(x => x.Id == S("id")) is { } roms) { if (!Directory.Exists(roms.Folder)) throw new Exception("That ROM folder isn't there anymore. Choose a new one"); HandTo(roms.Folder); }
                break;
            case "installProgram": await InstallProgram(S("name"), S("repo"), S("title")); break;
#if DEBUG
            case "findFile": var hit = await Installs.Find(S("name"), RetroShop.HomeOf(S("name")) is { } hub && !hub.StartsWith("http") ? hub : null); Send(new { type = "found", name = S("name"), file = hit == null ? "none" : $"{hit.Tag} | {hit.Name} | {hit.Digest != null} | {new Uri(hit.Url).Host}" }); break;
#endif
            case "github": await SendGitHub(S("repo")); break;
            case "openLink": if (Uri.TryCreate(S("url"), UriKind.Absolute, out var link) && link.Scheme is "https" or "http") HandTo(link.AbsoluteUri); break;
            case "addEmulator": await AddEmulator(); break;
            case "addShopEmulator": await AddShopEmulator(S("link")); break;
            case "removeShopEmulator": _store.ShopEmulators.RemoveAll(o => o.Repo == S("repo")); _store.Save(); await RetroDo("emulators", m); break;
            case "setUpEmulator": await SetUpEmulator(m["system"]!.Deserialize<EmuSystem>(Store.Json)!); break;
            case "rescanRoms": await RescanRoms(S("id")); break;
            case "changeRoms": await ChangeRoms(S("id")); break;
            case "updateProgram": await UpdateProgram(S("id")); break;
            case "checkPrograms": await CheckPrograms(true); break;
            case "checkWinii": await CheckWinii(true); break;
            case "updateWinii": await UpdateWinii(); break;
            case "removeProgram": await RemoveProgram(S("id")); break;
            case "uninstall": await Uninstall(S("id")); break;
            case "openDownloads": Open("steam://open/downloads"); break;
            case "saveSteam":
                var sk = S("key").Trim();
                if (sk.Length != 32 || !sk.All(char.IsAsciiHexDigit)) throw new Exception("A Steam key is 32 letters and numbers");
                await _library.Refresh(sk);
                _library.Key = sk; _store.SteamKey = ArtSite.Lock(sk); _store.Save();
                Send(new { type = "keySaved" }); await Rescan();
                Toast($"Connected. You own {_library.Games.Count} Steam games");
                break;
            case "removeSteam": _library.Forget(); _store.SteamKey = null; _store.Save(); await Rescan(); break;
            case "openSteamKey": Open("https://steamcommunity.com/dev/apikey"); break;
            case "shop": await ShopPage(S("store"), S("view"), S("arg")); break;
            case "openShop": OpenShop(S("store"), S("id")); break;
            case "retro": await RetroDo(S("op"), m); break;
            case "rgb": await RgbDo(S("op")); break;
            case "openApp": await OpenApp(S("name")); break;
            case "site": ShowStore(S("store"), S("id")); break;
            case "scanArt": await ScanArt(); break;
            case "exportTheme":
                var saveTo = new SaveFileDialog { Title = "Export theme", Filter = ThemeFiles, DefaultExt = ".winiitheme", FileName = string.Concat(S("name").Split(Path.GetInvalidFileNameChars())) };
                if (saveTo.ShowDialog(this) == true) { await File.WriteAllTextAsync(saveTo.FileName, S("text")); Toast($"Saved {Path.GetFileName(saveTo.FileName)}"); }
                break;
            case "importTheme":
                if (PickFile("Choose a theme", ThemeFiles) is { } themeFile)
                    Send(new { type = "themeFile", text = new FileInfo(themeFile).Length > 20_000 ? "" : await File.ReadAllTextAsync(themeFile) });
                break;
            case "removeKey": _site.Key = null; _store.ArtKey = null; SaveAndSend(); break;
            case "openSite": Process.Start(new ProcessStartInfo("https://www.steamgriddb.com/profile/preferences") { UseShellExecute = true }); break;
            case "findArt": await FindArt(S("id"), S("kind")); break;
            case "useArt":
                if (!_offered.Contains(S("url")) || !_games.ContainsKey(S("id"))) break;
                var saved = await _site.Download(S("url"), ArtDir);
                var target = _store.Meta(S("id"));
                if (S("kind") == "logo") { DeleteCopy(target.Logo); target.Logo = saved; }
                else if (S("kind") == "banner") { DeleteCopy(target.Banner); target.Banner = saved; }
                else { DeleteCopy(target.Art); target.Art = saved; }
                _store.Save(); await Rescan();
                Send(new { type = "artSaved" });
                break;
            case "pickExe": SendPicked(S("field"), PickFile("Choose the emulator", "Programs|*.exe")); break;
            case "pickFolder":
                var d = new OpenFolderDialog { Title = "Choose the folder with your games" };
                SendPicked(S("field"), d.ShowDialog(this) == true ? d.FolderName : null);
                break;
            case "saveSystem":
                var sys = m["system"]!.Deserialize<EmuSystem>(Store.Json)!;
                if (string.IsNullOrWhiteSpace(sys.Name)) throw new Exception("Give the system a name first");
                if (!File.Exists(sys.Exe)) throw new Exception("Choose the emulator program first");
                if (!Directory.Exists(sys.Folder)) throw new Exception("Choose the games folder first");
                if (!new[] { "{rom}", "{name}", "{foldername}" }.Any(sys.Args.Contains)) throw new Exception("Launch options need {rom} where the game file goes");
                await KeepSystem(sys); Send(new { type = "systemSaved" });
                break;
            case "removeSystem":
                foreach (var w in _store.Widgets.Where(w => w.Tab == "sys:" + S("id")).ToList()) DropWidget(w);
                _store.Systems.RemoveAll(s => s.Id == S("id"));
                _store.Orders.Remove("sys:" + S("id")); _store.Folders.Remove("sys:" + S("id"));
                _store.Save(); await Rescan();
                break;
            case "saveGroup":
                var name = S("name").Trim();
                if (name == "") throw new Exception("Give the group a name first");
                var group = _store.Groups.Find(x => x.Id == S("id"));
                if (group == null) _store.Groups.Add(group = new CustomGroup { Id = Guid.NewGuid().ToString("N")[..8] });
                group.Name = name;
                if (S("game") != "" && !group.Games.Contains(S("game"))) group.Games.Add(S("game"));
                Send(new { type = "groupSaved" });
                SaveAndSend();
                break;
            case "layout":
                _store.Orders[S("group")] = m["order"].Deserialize<List<string>>(Store.Json)!;
                _store.Folders[S("group")] = m["folders"].Deserialize<List<Folder>>(Store.Json)!;
                _store.Tabs = m["tabs"].Deserialize<List<string>>(Store.Json)!;
                SaveAndSend();
                break;
            case "removeGroup" when _store.Widgets.Any(w => w.Tab == "grp:" + S("id")): foreach (var w in _store.Widgets.Where(w => w.Tab == "grp:" + S("id")).ToList()) DropWidget(w); goto case "removeGroup";
            case "removeGroup": _store.Orders.Remove("grp:" + S("id")); _store.Folders.Remove("grp:" + S("id")); _store.Groups.RemoveAll(x => x.Id == S("id")); SaveAndSend(); break;
            case "pick": // value: true to add, false to take out, nothing to leave it automatic
                var picks = _store.Picks.TryGetValue(S("group"), out var had) ? had : _store.Picks[S("group")] = new();
                if (m["value"] is { } choice) picks[S("game")] = choice.GetValue<bool>(); else picks.Remove(S("game"));
                SaveAndSend();
                break;
            case "groupGame":
                var into = _store.Groups.Find(x => x.Id == S("id"));
                if (into != null && !into.Games.Remove(S("game"))) into.Games.Add(S("game"));
                SaveAndSend();
                break;
            case "quit": Close(); break;
            case "startup": Startup.Set((bool?)m["on"] == true); SaveAndSend(); break;
            case "taskManager": Open("taskmgr.exe"); break;
            case "windowsSettings": Open("ms-settings:"); break;
            case "power": if (await Power.Do(S("what")) is { } wrong) Send(new { type = "toast", text = wrong, error = true }); break;
        }
    }

    const string ThemeFiles = "Winii themes|*.winiitheme";
    const string Pictures = "Pictures|*.png;*.jpg;*.jpeg;*.webp";
    static readonly string ArtDir = Path.Combine(Store.Dir, "art");

    /// <summary>Uploads are copied, so the original can be moved or deleted.</summary>
    static string CopyArt(string file)
    {
        Directory.CreateDirectory(ArtDir);
        var copy = Path.Combine(ArtDir, Guid.NewGuid().ToString("N") + Path.GetExtension(file).ToLowerInvariant());
        File.Copy(file, copy);
        File.SetLastWriteTimeUtc(copy, DateTime.UtcNow); // a new date makes the interface load the new picture
        return copy;
    }

    /// <summary>Removes a replaced upload. Only ever touches Winii's own copies.</summary>
    static void DeleteCopy(string? file)
    {
        if (file != null && file.StartsWith(ArtDir, StringComparison.OrdinalIgnoreCase)) try { File.Delete(file); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } // still being shown
    }

    void SendPicked(string field, string? path) { if (path != null) Send(new { type = "picked", field, path }); }

    string? PickFile(string title, string filter)
    {
        var d = new OpenFileDialog { Title = title, Filter = filter, DereferenceLinks = false };
        return d.ShowDialog(this) == true ? d.FileName : null;
    }

    async Task AddGame()
    {
        if (PickFile("Choose an app", "Apps and shortcuts|*.exe;*.lnk;*.url;*.bat") is not { } path) return;
        if (_store.Custom.Any(c => c.Path.Equals(path, StringComparison.OrdinalIgnoreCase))) { Toast("That app is already here"); return; }
        _store.Custom.Add(new CustomGame { Id = "pc:" + Guid.NewGuid().ToString("N")[..10], Name = Path.GetFileNameWithoutExtension(path), Path = path });
        _store.Save();
        await Rescan();
        Toast("App added");
    }

    int _scans, _shownScan;
    async Task Rescan()
    {
        var turn = ++_scans;
        // Snapshot on the UI thread; the scan itself can touch slow drives.
        var custom = _store.Custom.ToList(); var owned = _library.Key == null ? new() : _library.Games; var systems = _store.Systems.ToList();
        var found = await Task.Run(() => { SteamHours.Refresh(); return Scanner.All(custom, systems, owned); });
        if (turn < _shownScan) return; _shownScan = turn; // one that started later is already showing
        foreach (var g in found)
        {
            ApplyOwnArt(g);
            if (_store.Metas.GetValueOrDefault(g.Id)?.Name is { } name) (g.Original, g.Name) = (g.Name, name);
        }
        found = found.OrderBy(g => g.Name, StringComparer.CurrentCultureIgnoreCase).ToList(); // names may have changed
        _games = found.GroupBy(g => g.Id).ToDictionary(g => g.Key, g => g.First());
        SendState();
        _ = FillMissingArt(); _ = CheckPrograms(false); if (!_selfTimer.IsEnabled) { SelfUpdate.Clean(); _selfTimer.Tick += async (_, _) => await CheckWinii(false); _selfTimer.Start(); _ = CheckWinii(false); }
    }

    async Task<List<Achievement>> ReadAchievements(Game g) =>
        g.Group == "steam" ? await Task.Run(() => SteamAchievements.Read(g.Id)) : await _retro.Read(g);

    async Task Remember(Game g)
    {
        try
        {
            var list = await ReadAchievements(g);
            if (list.Count > 0 && _store.Meta(g.Id).Seen == null) { _store.Meta(g.Id).Seen = list.Where(a => a.Earned).Select(a => a.Id).ToList(); _store.Save(); }
        }
        catch (ArtSiteException) { } // offline: the first check will do this instead
    }

    /// <summary>Tells the user about achievements earned since last time. Looks again after each wait, since saving can lag behind a game closing.</summary>
    async Task CheckAchievements(params int[] waits)
    {
        if (_checking) return;
        _checking = true;
        try
        {
            foreach (var wait in waits)
            {
                await Task.Delay(wait * 1000);
                foreach (var g in _games.Values.Where(g => (g.Group == "steam" && g.Installed) || _played.Contains(g.Id)).ToList())
                {
                    List<Achievement> list;
                    try { list = await ReadAchievements(g); } catch (ArtSiteException) { continue; }
                    var earned = list.Where(a => a.Earned).ToList(); if (list.Count == 0) continue;
                    var meta = _store.Meta(g.Id); var seen = meta.Seen;
                    var fresh = seen == null ? new() : earned.Where(a => !seen.Contains(a.Id)).ToList();
                    if (seen != null && fresh.Count == 0) continue;
                    meta.Seen = earned.Select(a => a.Id).ToList(); _store.Save();
                    if (fresh.Count == 0) continue; // first look at this game: nothing to compare with
                    Notify("achievement", fresh.Count == 1 ? "New achievement" : $"{fresh.Count} new achievements", fresh.Count == 1 ? $"{fresh[0].Name} in {g.Name}" : g.Name, g.Id);
                    Send(new { type = "achievements", id = g.Id, list });
                }
            }
        }
        finally { _checking = false; }
    }

    DiscordFriends NewFriends() => new(_discord)
    {
        Refresh = ArtSite.Unlock(_store.DiscordFriends),
        RefreshChanged = token => Dispatcher.InvokeAsync(() => { _store.DiscordFriends = token == null ? null : ArtSite.Lock(token); _store.Save(); }),
        ChatChanged = SendChat,
        CallChanged = note => { Send(new { type = "call", call = _friends.Call_ }); if (note != null) Toast(note); },
        Texted = (id, name, text) => Notify("message", name, text, id),
        Missed = (id, name) => Notify("missed", "Missed call", name, id),
        Ringing = (id, name) => Send(new { type = "ringing", id, name })
    };

    void SendChat(string id) => Send(new { type = "chat", id, lines = _friends.Chat(id) });

    /// <summary>Does one thing with friends if asked, then sends the panel the current list.</summary>
    async Task Friends(string op, string id, string text)
    {
        string? error = null;
        try
        {
            switch (op)
            {
                case "open": await _friends.Start(); break;
                case "approve": await _friends.Approve(); Activate(); break;
                case "status": await _friends.SetStatus(id); break;
                case "chat": _friends.Show(id); SendChat(id); await _friends.Load(id); SendChat(id); return;
                case "close": _friends.Show(""); break;
                case "call": await _friends.StartCall(id); return;
                case "answer": await _friends.Answer(id); return;
                case "hangup": await _friends.HangUp(null); return;
                case "mute": _friends.Mute(id == "on"); return;
                case "say": await _friends.Say(id, text); Send(new { type = "said", id, ok = true }); return;
            }
        }
        catch (DiscordException ex)
        {
            if (op == "say") { Send(new { type = "said", id, ok = false }); Toast(ex.Message, true); return; }
            if (op is "call" or "answer") { Toast(ex.Message, true); return; }
            if (op == "chat") { Send(new { type = "chat", id, lines = _friends.Chat(id), error = ex.Message }); return; }
            error = ex.Message;
        }
        Send(new { type = "friends", error, connected = _friends.Connected, approved = _friends.Refresh != null, hasSecret = _discord.Secret != null, status = _friends.MyStatus(), list = _friends.List() });
    }

    void Browsing() => _discord.SetActivity("Browsing games", null, _opened);

    /// <summary>Does one thing in Discord if asked, then sends the panel everything it shows.</summary>
    async Task Discord(string op, string id)
    {
        string? error = null; JsonNode? guilds = null, channels = null, call = null, voice = null;
        try
        {
            switch (op)
            {
                case "approve": await _discord.Approve(); break;
                case "join": await _discord.Ask("SELECT_VOICE_CHANNEL", new JsonObject { ["channel_id"] = id, ["force"] = true }, 20); break;
                case "leave": await _discord.Ask("SELECT_VOICE_CHANNEL", new JsonObject { ["channel_id"] = null, ["force"] = true }); break;
                case "mute" or "deaf": await _discord.Ask("SET_VOICE_SETTINGS", new JsonObject { [op] = id == "on" }); break;
            }
        }
        catch (DiscordException ex) { error = ex.Message; }
        if (_discord.Approved)
            try
            {
                if (op is "open" or "approve") guilds = (await _discord.Ask("GET_GUILDS", new JsonObject()))?["guilds"]?.DeepClone();
                if (op == "channels") channels = (await _discord.Ask("GET_CHANNELS", new JsonObject { ["guild_id"] = id }))?["channels"]?.DeepClone();
                call = await _discord.Ask("GET_SELECTED_VOICE_CHANNEL", new JsonObject());
                voice = await _discord.Ask("GET_VOICE_SETTINGS", new JsonObject());
            }
            catch (DiscordException ex) { error ??= ex.Message; }
        Send(new
        {
            type = "discord", error = error ?? _discord.Problem, connected = _discord.Connected, approved = _discord.Approved, hasSecret = _discord.Secret != null, guilds, channels,
            guild = op == "channels" ? id : null, mute = voice?["mute"], deaf = voice?["deaf"],
            call = call == null ? null : new
            {
                id = call["id"]?.ToString(), name = call["name"]?.ToString(),
                people = (call["voice_states"] as JsonArray ?? new()).Select(v => new
                {
                    name = v?["nick"]?.ToString() is { Length: > 0 } nick ? nick : v?["user"]?["global_name"]?.ToString() ?? v?["user"]?["username"]?.ToString(),
                    picture = v?["user"]?["avatar"]?.ToString() is { Length: > 0 } a ? $"https://cdn.discordapp.com/avatars/{v["user"]!["id"]}/{a}.png?size=64" : null,
                    muted = new[] { "mute", "self_mute", "deaf", "self_deaf" }.Any(k => v?["voice_state"]?[k]?.ToString() == "true")
                })
            }
        });
    }

    /// <summary>The critters dance to Spotify while Winii is in front. The rest of the time nothing is listened to.</summary>
    void Hear()
    {
        if (_media.Song != _heard) { _heard = _media.Song; _listener.NewSong(); if (_heard != "" && _media.Silent && _spotify.Refresh != null) _ = AskModes(); }
        if (_media.Playing && IsActive) _listener.Start(); else _listener.Stop();
    }

    /// <summary>Lists the open windows for the Opened Apps group. Pictures are only taken while that group is on screen.</summary>
    async Task LookAtWindows()
    {
        if (_looking) return; _looking = true;
        try
        {
            var photos = _previews; var before = _open; _open = await Task.Run(() => OpenWindows.Now(before)); if (photos && _open.All(o => OpenWindows.Version(o.Handle) == 0)) SendWindows(); // names first, pictures right after
            if (photos) { var all = _open.ToList(); await Task.Run(() => { foreach (var o in all) try { OpenWindows.Photograph(o.Handle); } catch (Exception ex) when (ex is ArgumentException or OutOfMemoryException or System.Runtime.InteropServices.COMException or NotSupportedException) { Debug.WriteLine(ex); } }); }
            SendWindows();
        }
        finally { _looking = false; }
    }

    void SendWindows() => Send(new { type = "windows", list = _open.Select(o =>
    {
        // The game or app it belongs to, when Winii knows it
        var g = _games.Values.FirstOrDefault(g => g.Installed && g.Rom == null && (o.Family != null ? g.Id.StartsWith("app:" + o.Family + "!", StringComparison.OrdinalIgnoreCase) || g.Id.Equals("xbox:" + o.Family, StringComparison.OrdinalIgnoreCase) : o.Exe != null && (g.Target.Equals(o.Exe, StringComparison.OrdinalIgnoreCase) || g.Folders?.Any(f => o.Exe.StartsWith(f.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) == true)));
        var v = OpenWindows.Version(o.Handle);
        return new { id = "win:" + o.Handle, name = o.Title, source = g?.Name ?? (o.Exe != null ? OpenWindows.NameOf(o.Exe) : "App"), game = g?.Id, small = o.Minimized, icon = o.Exe != null && o.Family == null ? "/window/icon/" + o.Handle : null, shot = v == 0 ? null : $"/window/{o.Handle}?v={v}" };
    }) });

    bool _keyTaken, _snapping;
    async Task<string?> Screenshot()
    {
        if (_snapping) return null; _snapping = true;
        try
        {
            var (window, exe) = Gallery.Front(); var name = window == new System.Windows.Interop.WindowInteropHelper(this).Handle ? "Winii" : NameFor(exe) ?? (exe == null ? "Screenshot" : OpenWindows.NameOf(exe));
            var file = await Task.Run(() => Gallery.Take(window, name)); Send(new { type = "snapped", ok = file != null }); if (file != null) SendPhotos(); return file;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or OutOfMemoryException or System.Runtime.InteropServices.COMException) { Toast("The screenshot couldn't be saved: " + ex.Message, true); return null; }
        finally { _snapping = false; }
    }

    string? NameFor(string? exe) => exe == null ? null : _games.Values.FirstOrDefault(g => g.Installed && g.Rom == null && (g.Target.Equals(exe, StringComparison.OrdinalIgnoreCase) || g.Folders?.Any(f => exe.StartsWith(f.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) == true))?.Name;
    void SendPhotos() { var all = Gallery.List(); if (_store.PhotoFavs.RemoveAll(f => all.All(p => p.File != f)) > 0) _store.Save(); Send(new { type = "photos", keyTaken = _keyTaken, list = all.Select(p => new { p.Name, p.File, p.When, v = p.Version.ToString(), video = Gallery.IsVideo(p.File), fav = _store.PhotoFavs.Contains(p.File) }) }); }

    // ---------- the calendar ----------
    readonly System.Windows.Threading.DispatcherTimer _reminders = new() { Interval = TimeSpan.FromSeconds(10) };
    void EventDo(string op, JsonObject m)
    {
        if (op == "delete") _store.Events.RemoveAll(e => e.Id == m["id"]?.ToString());
        if (op == "save")
        {
            var e = m["event"]!.Deserialize<CalEvent>(Store.Json)!; if (!e.Start(out _)) throw new Exception("Pick a date and time first"); if (string.IsNullOrWhiteSpace(e.Name)) throw new Exception("Give the event a name first");
            var at = _store.Events.FindIndex(x => x.Id == e.Id); var was = at < 0 ? null : _store.Events[at]; var now = DateTime.Now;
            // Reminders for things already over don't go off, but one for something still ahead does, even if its time just passed
            e.Reminded = was != null && (was.Date, was.Time, was.Remind, was.Repeat) == (e.Date, e.Time, e.Remind, e.Repeat) ? was.Reminded : e.Due(now) is { } due && due > now ? DateTime.MinValue : now;
            if (at < 0) { e.Id = "ev-" + Guid.NewGuid().ToString("N")[..10]; _store.Events.Add(e); } else _store.Events[at] = e;
        }
        SaveAndSend(); Remind();
    }
    /// <summary>Gives any reminder whose time has come, including ones missed while Winii was closed. A repeating event only gives its newest.</summary>
    void Remind()
    {
        if (!_reminders.IsEnabled) { _reminders.Tick += (_, _) => Remind(); _reminders.Start(); }
        var now = DateTime.Now;
        foreach (var e in _store.Events.ToList())
        {
            if (e.Due(now) is not { } at || at.AddMinutes(-e.Remind) <= e.Reminded) continue; e.Reminded = now;
            var day = at.Date == now.Date ? "Today" : at.Date == now.Date.AddDays(1) ? "Tomorrow" : at.Date == now.Date.AddDays(-1) ? "Yesterday" : at.ToString("ddd, MMM d", US); var past = e.Time == "" ? at.Date < now.Date : at < now.AddMinutes(-2);
            Notify("event", e.Name, (past ? "Missed: " : "") + day + (e.Time == "" ? "" : " at " + at.ToString("h:mm tt", US)), e.Id);
        }
    }
    static readonly System.Globalization.CultureInfo US = System.Globalization.CultureInfo.GetCultureInfo("en-US");

    // ---------- weather ----------
    async Task WeatherDo(string op, JsonObject m)
    {
        var key = m["key"]?.ToString() ?? "";
        try
        {
            if (op == "find") { Send(new { type = "weather", op, key, list = await Weather.Find(key) }); return; }
            var metric = (bool?)m["metric"] == true; double lat, lon;
            if ((bool?)m["here"] == true) { if (await Weather.Here() is not { } p) { Send(new { type = "weather", op, key, error = "Windows won't share this PC's location. Turn it on in Windows settings under Privacy, or add your city instead.", noPlace = true }); return; } (lat, lon) = p; }
            else (lat, lon) = ((double)m["lat"]!, (double)m["lon"]!);
            Send(new { type = "weather", op, key, data = await Weather.Forecast(lat, lon, metric) });
        }
        catch (ArtSiteException ex) { Send(new { type = "weather", op, key, error = ex.Message }); }
    }

    // ---------- notes ----------
    void SendPads() { var all = Notepad.List(); if (_store.PadFavs.RemoveAll(f => all.All(p => p.File != f)) > 0) _store.Save(); Send(new { type = "pads", list = all.Select(p => new { p.Name, p.File, p.When, p.V, p.Text, fav = _store.PadFavs.Contains(p.File) }) }); }
    async Task PadDo(string op, string name, JsonObject m)
    {
        if (op == "list") { SendPads(); return; }
        if (op == "write") { string saved; try { saved = Notepad.Write(name, m["v"]?.ToString() ?? "", m["name"]?.ToString() ?? "", m["text"]?.ToString() ?? ""); } catch { Send(new { type = "padFailed", key = m["key"]?.ToString() }); throw; } Send(new { type = "padSaved", key = m["key"]?.ToString(), file = Path.GetFileName(saved), v = Notepad.Version(saved), copied = name != "" && name != Path.GetFileName(saved) }); SendPads(); return; }
        if (Notepad.Find(name) is not { } full) { SendPads(); throw new Exception("That note isn't there anymore"); }
        switch (op)
        {
            case "read": Send(new { type = "padText", file = name, v = Notepad.Version(full), text = Notepad.Read(full) }); return;
            case "tick": Notepad.Tick(full, (int)m["line"]!, m["was"]!.ToString(), (bool)m["on"]!); break;
            case "copy": try { Clipboard.SetText(Notepad.Read(full) is { Length: > 0 } t ? t : " "); Toast("Copied"); } catch (System.Runtime.InteropServices.COMException) { Toast("Windows couldn't copy that. Try again", true); } return;
            case "fav": if (!_store.PadFavs.Remove(name)) _store.PadFavs.Add(name); _store.Save(); break;
            case "delete": Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(full, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin); Toast("Moved to the Recycle Bin"); break;
            case "rename": { string now; try { now = Path.GetFileName(Notepad.Rename(full, m["to"]?.ToString() ?? "")); } catch { Send(new { type = "padRenamed", from = name, to = name }); throw; } var i = _store.PadFavs.IndexOf(name); if (i >= 0) { _store.PadFavs[i] = now; _store.Save(); } var shown = _store.Widgets.Where(w => w.Note == name).ToList(); if (shown.Count > 0 && now != name) { shown.ForEach(w => w.Note = now); SaveAndSend(); } Send(new { type = "padRenamed", from = name, to = now }); break; }
            case "export":
                var d = new SaveFileDialog { Title = "Export note", Filter = "Markdown|*.md|Plain text|*.txt", DefaultExt = ".md", FileName = Path.GetFileNameWithoutExtension(name) };
                if (d.ShowDialog(this) == true) { if (d.FileName.EndsWith(".txt", StringComparison.OrdinalIgnoreCase)) await File.WriteAllTextAsync(d.FileName, Notepad.Plain(Notepad.Read(full)).Replace("\n", "\r\n")); else if (!d.FileName.Equals(full, StringComparison.OrdinalIgnoreCase)) await Task.Run(() => File.Copy(full, d.FileName, true)); Toast("Note exported"); } return;
        }
        SendPads();
    }

    async Task PhotoDo(string op, string name, JsonObject m)
    {
        if (Gallery.Find(name) is not { } full) { SendPhotos(); throw new Exception(Gallery.IsVideo(name) ? "That video isn't there anymore" : "That picture isn't there anymore"); } var video = Gallery.IsVideo(name);
        switch (op)
        {
            case "copy": try { Gallery.Copy(full); Toast("Copied"); } catch (System.Runtime.InteropServices.COMException) { Toast("Windows couldn't copy that. Try again", true); } return;
            case "fav": if (!_store.PhotoFavs.Remove(name)) _store.PhotoFavs.Add(name); _store.Save(); break;
            case "delete": Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(full, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin); Toast("Moved to the Recycle Bin"); break;
            case "rename": { var now = Path.GetFileName(Gallery.Rename(full, m["to"]?.ToString() ?? "")); var i = _store.PhotoFavs.IndexOf(name); if (i >= 0) { _store.PhotoFavs[i] = now; _store.Save(); } CtRenamed(name, now); Send(new { type = "photoRenamed", from = name, to = now }); break; }
            case "save":
                var d = new SaveFileDialog { Title = video ? "Save video" : "Save picture", Filter = $"This kind of file|*{Path.GetExtension(name)}", DefaultExt = Path.GetExtension(name), FileName = name };
                if (d.ShowDialog(this) == true) { if (!d.FileName.Equals(full, StringComparison.OrdinalIgnoreCase)) await Task.Run(() => File.Copy(full, d.FileName, true)); Toast(video ? "Video saved" : "Picture saved"); } return;
            case "crop": EditPicture(full, m); return;
            case "edit": await EditVideo(full, m); return;
            case "art":
                var id = m["game"]?.ToString() ?? ""; if (!_games.TryGetValue(id, out var g)) return; var meta = _store.Meta(id); var banner = m["kind"]?.ToString() == "banner"; var old = banner ? meta.Banner : meta.Art; string? still = null; if (video) { still = Path.Combine(Path.GetTempPath(), "winii-" + Guid.NewGuid().ToString("N") + ".jpg"); File.WriteAllBytes(still, Convert.FromBase64String(m["data"]!.ToString())); } // the frame picked from the video
                var copy = await Task.Run(() => CopyArt(still ?? full)); if (still != null) File.Delete(still);
                if (banner) meta.Banner = copy; else meta.Art = copy; DeleteCopy(old); _store.Save(); await Rescan(); Toast($"{(banner ? "Banner" : "Box art")} set for {g.Name}"); return;
        }
        SendPhotos();
    }

    List<Browser> _browsers = new();
    void SendBrowsers() => Send(new { type = "browsers", list = _browsers.Select((b, i) => new { b.Id, b.Name, icon = "/browser/" + i }) });

    // ---------- widgets ----------
    static readonly string WidgetDir = Path.Combine(Store.Dir, "widgets");
    static string? WidgetFile(string? name) => name != null && name == Path.GetFileName(name) && Path.Combine(WidgetDir, name) is var full && File.Exists(full) ? full : null;
    static IEnumerable<string> FilesOf(Widget w) => (w.Shots ?? new()).Select(s => s.File).Append(w.File ?? "").Where(f => f != "");
    /// <summary>Deletes Winii's own copies of these, unless some widget still shows them.</summary>
    void Unused(IEnumerable<string> files) { foreach (var name in files.Distinct().ToList()) if (!_store.Widgets.SelectMany(FilesOf).Contains(name) && WidgetFile(name) is { } f) try { File.Delete(f); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } }
    void DropWidget(Widget w) { _store.Widgets.Remove(w); Unused(FilesOf(w)); }
    void WidgetDo(string op, JsonObject m)
    {
        if (op is "pick" or "gallery")
        {
            List<string> from;
            if (op == "gallery") from = (m["files"] as JsonArray ?? new()).Select(f => Gallery.Find(f!.ToString())).OfType<string>().ToList();
            else { var d = new OpenFileDialog { Title = "Choose pictures or GIFs", Filter = "Pictures and GIFs|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp", DereferenceLinks = false, Multiselect = (bool?)m["many"] == true }; if (d.ShowDialog(this) != true) return; from = d.FileNames.ToList(); }
            if (from.Any(f => new FileInfo(f).Length > 80_000_000)) throw new Exception("One of those is too big. Choose files under 80 MB"); Directory.CreateDirectory(WidgetDir);
            var names = from.Take(300).Select(f => { var name = Guid.NewGuid().ToString("N") + Path.GetExtension(f).ToLowerInvariant(); File.Copy(f, Path.Combine(WidgetDir, name)); return name; }).ToList(); Send(new { type = "widgetPicked", files = names }); return;
        }
        if (op == "discard") { Unused((m["files"] as JsonArray ?? new()).Select(f => f!.ToString())); return; }
        if (op == "delete") { if (_store.Widgets.FirstOrDefault(w => w.Id == m["id"]?.ToString()) is { } gone) DropWidget(gone); }
        if (op == "save") { var w = m["widget"]!.Deserialize<Widget>(Store.Json)!; if (!w.Id.StartsWith("wid:")) return; if (m["order"] is JsonArray order) _store.Orders[w.Tab] = order.Select(x => x!.ToString()).ToList(); var at = _store.Widgets.FindIndex(x => x.Id == w.Id); if (at < 0) _store.Widgets.Add(w); else { var was = _store.Widgets[at]; _store.Widgets[at] = w; Unused(FilesOf(was)); } }
        SaveAndSend();
    }

    bool _live; // one of Winii's windows is the one in front
    void CheckAway() { if (IsActive || _extras.Values.Any(x => x.IsActive)) return; _live = false; Send(new { type = "active", on = false }); Hear(); _windows.Stop(); }

    // ---------- connections ----------
    System.Windows.Threading.DispatcherTimer? _charge;
    /// <summary>Keeps the battery at the top right, on devices that have one: when Windows says it changed, and twice a minute for the time left.</summary>
    async Task ChargeWatch()
    {
        if (_charge == null)
        {
            _charge = new() { Interval = TimeSpan.FromSeconds(30) }; _charge.Tick += (_, _) => _ = SendCharge();
            try { Windows.Devices.Power.Battery.AggregateBattery.ReportUpdated += (_, _) => Dispatcher.InvokeAsync(SendCharge); } catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { Debug.WriteLine(ex); }
            Microsoft.Win32.SystemEvents.PowerModeChanged += (_, _) => Dispatcher.InvokeAsync(SendCharge);
        }
        await SendCharge();
    }
    async Task SendCharge() { var state = await Task.Run(Charge.Read); if (_charge != null) _charge.IsEnabled = state != null; Send(new { type = "battery", state }); }
    async Task ChargeSaver(bool on)
    {
        // What it was before goes back when it's turned off
        if (on) { if (Charge.SaverLevel() is >= 0 and < 100 and var was) { _store.Settings["saverWas"] = was; _store.Save(); } Charge.SetSaverLevel(100); }
        else Charge.SetSaverLevel(_store.Settings["saverWas"]?.GetValue<int>() is { } back and < 100 ? back : 20);
        await Task.Delay(300); await SendCharge();
    }
    bool _linked;
    async Task LinkWatch() { if (!_linked) { _linked = true; Windows.Networking.Connectivity.NetworkInformation.NetworkStatusChanged += _ => Dispatcher.InvokeAsync(SendLink); } await SendLink(); }
    async Task SendLink() { var (by, online) = await Task.Run(Network.Link); Send(new { type = "link", by, online }); }
    readonly Network _net = new(); Bluetooth? _bt; CancellationTokenSource? _speed;
    static void Practice(Action real)
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_REAL") == null) return; // test builds leave the PC's settings alone
#endif
        real();
    }
    async Task Net(string op, JsonObject m)
    {
        if (op == "stop") { _speed?.Cancel(); return; }
        if (op == "speed")
        {
            _speed?.Cancel(); var stop = _speed = new(); void Tell(string part, double value) => Dispatcher.InvokeAsync(() => { if (!stop.IsCancellationRequested) Send(new { type = "speed", part, value }); });
            try { await Task.Run(() => _net.SpeedTest(Tell, stop.Token)); await Task.Delay(50); Send(new { type = "speed", part = "done", value = 0.0 }); } catch (OperationCanceledException) when (stop.IsCancellationRequested) { } catch (Exception ex) when (ex is System.Net.Http.HttpRequestException or OperationCanceledException or IOException) { Send(new { type = "speed", part = "error", value = 0.0 }); }
            return;
        }
        if (op == "join") { var r = await _net.Join(m["name"]!.ToString(), m["password"]?.ToString()); Send(new { type = "joined", name = m["name"]!.ToString(), result = r, tried = m["password"] != null }); }
        if (op == "leave") await _net.Leave();
        Send(new { type = "net", state = await _net.State(op == "scan") });
    }
    async Task Bt(string op, JsonObject m)
    {
        _bt ??= new Bluetooth((what, data) => Dispatcher.InvokeAsync(() => Send(new { type = "bt" + what, data }))); var id = m["id"]?.ToString() ?? "";
        switch (op)
        {
            case "on": case "off": await _bt.Turn(op == "on"); await Task.Delay(400); break;
            case "search": _bt.Search(); break; case "stop": _bt.Stop(); return; case "answer": _bt.Answer(m["value"]?.ToString()); return;
            case "pair": var wrong = await _bt.Pair(id); if (wrong == null) Toast("Paired"); else Toast(wrong, true); Send(new { type = "btpaired" }); break;
            case "remove": if (await Bluetooth.Remove(id)) Toast("Removed"); else Toast("Windows couldn't remove it", true); break;
        }
        Send(new { type = "bt", state = await _bt.State() });
    }
    void SendAudio() { var (speakers, mics) = AudioDevices.All(); Send(new { type = "audio", speakers, mics }); }

    // ---------- displays ----------
    JsonObject Placing => _store.Settings["screens"] as JsonObject ?? new(); System.Windows.Threading.DispatcherTimer? _undo; bool _placing;
    async Task Screens(string op, JsonObject m)
    {
        if (op == "wireless")
        {
            // Only Windows' own Cast panel may connect these. Once one is connected it shows up in the list by itself
            Practice(() => Open("ms-settings-connectabledevices:devicediscovery")); Send(new { type = "wireless", wifi = await _net.HasWifi() }); return;
        }
        if (op == "keep") { _undo?.Stop(); _undo = null; Displays.Keep(); }
        if (op == "undo") { _undo?.Stop(); _undo = null; Practice(Displays.Undo); await Task.Delay(1200); }
        if (op is "extend" or "mirror")
        {
            var ok = true; Practice(() => ok = Displays.Set(op == "mirror")); if (!ok) { Toast("Windows couldn't change the displays", true); return; } await Task.Delay(1200);
            _undo?.Stop(); _undo = new() { Interval = TimeSpan.FromSeconds(16) }; _undo.Tick += async (_, _) => { _undo?.Stop(); _undo = null; Practice(Displays.Undo); await Task.Delay(1200); await PlaceWindows(); Send(new { type = "displaysUndone" }); SendDisplays(); }; _undo.Start(); Send(new { type = "displaysChanged" }); // goes back by itself, in case the picture is gone
        }
        if (op == "place") { _store.Settings["screens"] = m["screens"]?.DeepClone(); _store.Save(); }
        await PlaceWindows(); SendDisplays();
    }
    List<Display> DisplayList()
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_DISPLAYS") is { } fake) return JsonSerializer.Deserialize<List<Display>>(fake, Store.Json)!; // made-up displays, as windows on the real one
#endif
        return Displays.All();
    }
    void SendDisplays() => Send(new { type = "displays", list = DisplayList(), screens = Placing });
    object? _screens; // what each window needs to know about the others

    /// <summary>Puts Winii's windows on the displays the user chose, opening and closing the extra ones as needed.</summary>
    async Task PlaceWindows()
    {
        if (_placing || _env == null) return; _placing = true;
        try
        {
            var all = DisplayList().Where(d => d.On && d.Copies == null).ToList(); if (all.Count == 0) return; string? Want(string k) => Placing[k]?.ToString(); Display? Of(string k) => all.FirstOrDefault(d => d.Id == Want(k));
            var menu = Of("menu") ?? all.FirstOrDefault(d => d.Main) ?? all[0]; var top = (bool?)Placing["dual"] == true && Of("top") is { } t && t.Id != menu.Id ? t : null; var plaza = Of("plaza") is { } p && p.Id != menu.Id && p.Id != top?.Id ? p : null;
            if (Want("menu") != null && ExtraWindow.PlaceOf(menu) is { } r && _full) { WindowState = WindowState.Normal; ExtraWindow.Move(this, r); WindowState = WindowState.Maximized; }
            foreach (var (role, where) in new[] { ("top", top), ("plaza", plaza) })
            {
                if (where == null) { if (_extras.Remove(role, out var gone)) { VlcCloseFor(role); gone.Allowed = true; gone.Web.Dispose(); gone.Close(); } continue; }
                if (!_extras.TryGetValue(role, out var x)) { _extras[role] = x = new ExtraWindow(role); x.Deactivated += (_, _) => Dispatcher.InvokeAsync(CheckAway, System.Windows.Threading.DispatcherPriority.Background); x.Activated += (_, _) => { if (!_live) { _live = true; Send(new { type = "active", on = true }); Hear(); _windows.Start(); } }; if (ExtraWindow.PlaceOf(where) is { } first) ExtraWindow.Move(x, first); x.Show(); await Prepare(x.Web, role); }
                if (ExtraWindow.PlaceOf(where) is { } place) ExtraWindow.Move(x, place);
            }
            string? Side(Display? d) => d == null ? null : Math.Abs(d.X - menu.X) >= Math.Abs(d.Y - menu.Y) ? d.X < menu.X ? "left" : "right" : d.Y < menu.Y ? "up" : "down";
            _screens = new { dual = top != null, plaza = Side(plaza) }; SendState();
        }
        finally { _placing = false; }
    }

    async Task AskModes() { try { var (shuffle, loop) = await _spotify.Modes(); _media.Remember(shuffle, loop); } catch (ArtSiteException) { } }

    static void Open(string address) => Process.Start(new ProcessStartInfo(address) { UseShellExecute = true });

    // ---------- notifications ----------

    void Notify(string kind, string title, string text, string target)
    {
        var note = new Note { Id = Guid.NewGuid().ToString("N")[..10], Kind = kind, Title = title, Text = text.Length > 200 ? text[..200] : text, Target = target, When = DateTimeOffset.Now.ToUnixTimeMilliseconds() };
        _store.Notes.Insert(0, note); if (_store.Notes.Count > 60) _store.Notes.RemoveRange(60, _store.Notes.Count - 60);
        SaveAndSend(); Send(new { type = "note", note });
    }

    NoteCard? _card;
    /// <summary>Another app is in front, so the notification shows over it. The page asks, since it knows about Do not disturb.</summary>
    void NoteOver(string id, string text, bool error)
    {
        _card ??= new() { Below = () => _ctOverTall }; var note = _store.Notes.FirstOrDefault(n => n.Id == id);
        if (note == null) { if (text != "") _card.Say(new(error ? "error" : "done", text, "", 4, null)); return; }
        _card.Say(new(note.Kind, note.Title, note.Text, note.Kind == "event" ? 8 : 5, () => { if (!Aside) { OpenWindows.Switch(new System.Windows.Interop.WindowInteropHelper(this).Handle); Activate(); } Send(new { type = "noteOpen", note }); }));
    }

    // ---------- installing, uninstalling and downloads ----------

    async Task RefreshLibrary()
    {
        if (_library.Key == null) return;
        try { if (await _library.Refresh(_library.Key)) await Rescan(); } catch (ArtSiteException) { } // the saved list still works
    }

    async Task Uninstall(string id)
    {
        if (!_games.TryGetValue(id, out var g) || !g.Installed || g.PartOfWindows) return;
        if (g.Group == "steam") { Open("steam://uninstall/" + id["steam:".Length..]); return; }
        if (g.Group == "epic") { Open(Scanner.EpicLibrary); return; }
        if (g.Group == "apps" && g.Package == null)
        {
            if (g.Remover == null || PcApps.Parse(g.Remover) is not { } run) { Open("ms-settings:appsfeatures"); return; }
            try { Process.Start(new ProcessStartInfo(run.Exe, run.Args) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == 1223) { } // the user said no to Windows' permission prompt
            catch (System.ComponentModel.Win32Exception) { Open("ms-settings:appsfeatures"); }
            return; // the list updates by itself once the program is gone
        }
        if (g.Package != null)
        {
            Toast($"Uninstalling {g.Name}…");
            var problem = await XboxGames.Remove(g.Package); PcApps.Forget(); await Rescan();
            Toast(problem == null ? $"{g.Name} was uninstalled" : $"{g.Name} wasn't uninstalled. {problem}", problem != null); return;
        }
        if (g.Rom == null) return;
        // Only drives with a Recycle Bin: anywhere else, Windows would delete the file for good.
        if (g.Rom.StartsWith(@"\\") || new DriveInfo(Path.GetPathRoot(g.Rom)!).DriveType != DriveType.Fixed) throw new Exception("That drive has no Recycle Bin, so delete the file yourself");
        Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(g.Rom, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
        await Rescan(); Toast($"{g.Name} is in the Recycle Bin");
    }

    // ---------- save backups ----------
    string? SaveFolder => _store.Settings["saveFolder"]?.GetValue<string>(); readonly SemaphoreSlim _saving = new(1);
    EmuSystem? SystemOf(Game g) => _store.Systems.Find(s => "sys:" + s.Id == g.Group);

    async Task BackUp(Game g, DateTime since)
    {
        if (SaveFolder is not { } folder || !(g.Rom != null || g.Id.StartsWith("pc:") && (_store.Updates.GetValueOrDefault(g.Target.ToLowerInvariant())?.Repo ?? Updates.Port(g.Target)) != null)) return; var known = _store.SaveFiles.GetValueOrDefault(g.Id)?.ToList() ?? new(); var sys = SystemOf(g);
        await _saving.WaitAsync();
        try
        {
            await Task.Delay(1500); // emulators may still be writing for a moment
            var made = await Task.Run(() => { if (!Directory.Exists(folder)) throw new IOException("the backup folder isn't there right now"); return Saves.After(folder, g, Saves.Roots(g, sys), since, known); });
            if (known.Count > 0) { _store.SaveFiles[g.Id] = known; _store.Save(); } if (made) Toast($"{g.Name}'s save was backed up");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { Toast($"{g.Name}'s save wasn't backed up: {ex.Message}", true); }
        finally { _saving.Release(); }
    }

    async void SendSaves(string id)
    {
        if (!_games.TryGetValue(id, out var g)) return; var folder = SaveFolder; var list = folder == null ? new() : await Task.Run(() => Saves.List(folder, g));
        Send(new { type = "saves", id, list = list.Select(x => new { x.Copy.When, x.Copy.Undo, files = x.Copy.Files.Count, shared = x.Copy.Files.Any(f => System.Text.RegularExpressions.Regex.IsMatch(f.From, @"\.(ps2|mcd|mcr|raw|vmu)$", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) }) });
    }

    async Task RestoreSave(string id, long when)
    {
        if (!_games.TryGetValue(id, out var g) || SaveFolder is not { } folder) return; var sys = SystemOf(g); var known = _store.SaveFiles.GetValueOrDefault(id)?.ToList() ?? new(); var exe = sys?.Exe ?? g.Target;
        await _saving.WaitAsync();
        try { await Task.Run(() => { if (Updates.Running(Path.GetDirectoryName(exe)!) is { } open) throw new Exception($"Close {open} first, then try again"); Saves.Restore(folder, g, Saves.Roots(g, sys), when, known); }); _store.SaveFiles[id] = known; _store.Save(); Toast($"{g.Name}'s save was restored"); }
        finally { _saving.Release(); }
        SendSaves(id);
    }

    // ---------- controllers ----------
    readonly System.Windows.Threading.DispatcherTimer _batteries = new() { Interval = TimeSpan.FromMinutes(1) }; readonly HashSet<string> _low = new();
    readonly Dictionary<string, (string Name, int Level)> _wii = new(); CancellationTokenSource? _wiiStop; // Wii Remotes, by where Windows keeps them

    void SendGamepads()
    {
        var paths = WiiRemotes.Paths(); foreach (var gone in _wii.Keys.Except(paths).ToList()) _wii.Remove(gone); foreach (var p in paths) _wii.TryAdd(p, ("", -1));
        Send(new { type = "gamepads", all = Pads.Everything().Select(p => new { p.Vendor, p.Product, p.Name, p.Kind, p.Level, words = Pads.Words(p.Kind, p.Level) }), slots = Pads.Batteries().Select(b => new { b.Kind, b.Level, words = Pads.Words(b.Kind, b.Level) }),
            wii = _wii.Values.Select(w => (w.Name, w.Level, Kind: w.Level < 0 ? "unknown" : "battery")).Select(w => new { w.Name, w.Kind, w.Level, words = Pads.Words(w.Kind, w.Level) }) });
    }

    /// <summary>Asks Wii Remotes for their battery, and while the Controllers page is open for their buttons too.</summary>
    async Task HearWii(bool buttons)
    {
        _wiiStop?.Cancel(); var stop = _wiiStop = new CancellationTokenSource(); if (!buttons) stop.CancelAfter(1500); SendGamepads();
        await Task.WhenAll(_wii.Keys.ToList().Select((path, n) => WiiRemotes.Listen(path,
            name => Dispatcher.BeginInvoke(() => { if (_wii.TryGetValue(path, out var w)) _wii[path] = (name, w.Level); }),
            level => Dispatcher.BeginInvoke(() => { if (_wii.TryGetValue(path, out var w)) { _wii[path] = (w.Name, level); SendGamepads(); } }),
            down => Dispatcher.BeginInvoke(() => { if (buttons && !stop.IsCancellationRequested) Send(new { type = "wii", index = n, down }); }), stop.Token)));
    }

    async void WatchBatteries()
    {
        try
        {
            if (IsActive && _wiiStop is null or { IsCancellationRequested: true }) await HearWii(false); else SendGamepads(); // left alone while something else may be using them
            var all = Pads.Batteries().Select(b => ("slot" + b.Slot, b.Kind, b.Level)).Concat(Pads.Everything().Where(p => p.Vendor != "045e").Select((p, n) => ($"{p.Vendor}{p.Product}{n}", p.Kind, p.Level))).Concat(_wii.Select(w => (w.Key, "battery", w.Value.Level)));
            var slotLow = false;
            foreach (var (id, kind, level) in all)
            {
                if (kind != "battery" || level is < 0 or > 1) { _low.Remove(id); continue; } // charged, plugged in or fresh batteries
                var first = _low.Add(id); if (id.StartsWith("slot")) slotLow = true; else if (slotLow && !_wii.ContainsKey(id)) continue; // some are listed both ways, and one notification is enough
                if (first) Notify("battery", "Controller battery is low", level == 0 ? "It's nearly empty, so charge it or change its batteries soon" : "Charge it or change its batteries soon", "gamepads");
            }
        }
        catch (Exception ex) when (ex is not OutOfMemoryException) { }
    }

    // ---------- new versions of Winii ----------
    readonly System.Windows.Threading.DispatcherTimer _selfTimer = new() { Interval = TimeSpan.FromHours(6) }; SelfUpdate.Release? _newer; int _selfAt = -1; bool _selfAsking;
    object MyVersion => new { version = SelfUpdate.Text(SelfUpdate.Mine), latest = _newer == null ? null : SelfUpdate.Text(_newer.Version), percent = _selfAt, asking = _selfAsking };
    void SendMe() => Send(new { type = "winii", me = MyVersion });

    async Task CheckWinii(bool asked)
    {
        if (_selfAsking || _selfAt >= 0) return; _selfAsking = true; SendMe();
        try
        {
            _newer = await SelfUpdate.Ask(); if (_newer == null) { if (asked) Toast("You have the newest Winii"); return; }
            var v = SelfUpdate.Text(_newer.Version); if (_store.Settings["updateTold"]?.ToString() == v) return; // once for each version
            _store.Settings["updateTold"] = v; Notify("update", $"Winii {v} is ready", "Update it in Settings", "winii");
        }
        catch (Exception ex) when (ex is System.Net.Http.HttpRequestException or OperationCanceledException or JsonException or InvalidOperationException) { if (asked) throw new Exception("Winii couldn't reach GitHub. Try again later"); }
        catch (Exception) when (!asked) { }
        finally { _selfAsking = false; SendMe(); }
    }

    async Task UpdateWinii()
    {
        if (_newer is not { } to || _selfAt >= 0 || _moving) return; _selfAt = 0; SendMe();
        try
        {
            var setup = await Task.Run(() => SelfUpdate.Get(to, n => Dispatcher.BeginInvoke(() => { if (_selfAt < 0 || n <= _selfAt) return; _selfAt = n; SendMe(); })));
            // The setup program waits for Winii to close, puts the new version in the same folder and opens it
            var go = new ProcessStartInfo(setup) { UseShellExecute = false }; foreach (var a in new[] { "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CURRENTUSER", "/UPDATE", "/DIR=" + AppContext.BaseDirectory.TrimEnd('\\') }) go.ArgumentList.Add(a);
            Process.Start(go)?.Dispose(); Close();
        }
        catch (Exception ex) { _selfAt = -1; SendMe(); throw new Exception(ex is System.Net.Http.HttpRequestException or IOException or OperationCanceledException or System.ComponentModel.Win32Exception ? "The update stopped: " + ex.Message : ex.Message); }
    }

    // ---------- moving everything to another computer ----------
    Transfer.Places Folders => new(Store.Dir, MusicDir, Gallery.Dir, Notepad.Dir, HomeDir, AppContext.BaseDirectory);
    static string HomeDir =>
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_USER") ??
#endif
        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    static string? TestFile =>
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_TRANSFER");
#else
        null;
#endif
    string? _incoming; bool _moving;

    Action<int> Moving() { var last = -1; return n => { if (n == last) return; last = n; Dispatcher.BeginInvoke(() => Send(new { type = "transfer", at = n })); }; }

    async Task TransferOut(string password)
    {
        if (_moving) return; if (password.Length is > 0 and < 8) throw new Exception("Make the password at least 8 characters");
        var file = TestFile; if (file == null) { var d = new SaveFileDialog { Title = "Save the transfer file", Filter = Transfer.Filter, DefaultExt = ".winii", FileName = $"Winii transfer {DateTime.Now:yyyy-MM-dd}" }; if (d.ShowDialog(this) != true) return; file = d.FileName; }
        _moving = true; try { var go = Transfer.Export(_store, _games.Values, Folders, file, password); var tell = Moving(); var info = await Task.Run(() => go(tell)); Send(new { type = "transfer", made = Path.GetFileName(file), size = new FileInfo(file).Length, info.Locked }); }
        catch (Exception ex) { Send(new { type = "transfer", failed = true }); throw new Exception(ex is IOException or UnauthorizedAccessException ? "The transfer file couldn't be saved there: " + ex.Message : ex.Message); }
        finally { _moving = false; }
    }

    void TransferPick()
    {
        if (_moving || (TestFile ?? PickFile("Choose a transfer file", Transfer.Filter)) is not { } file) return; var info = Transfer.Read(file); _incoming = file;
        Send(new { type = "transfer", info = new { info.Made, info.Shots, info.Notes, info.Songs, info.Saves, info.Art, info.Locked, name = Path.GetFileName(file), size = new FileInfo(file).Length } });
    }

    async Task TransferIn(string? password)
    {
        if (_moving || _incoming is not { } file) return; _moving = true;
        try
        {
            var tell = Moving(); var mine = Transfer.Copy(_store); var places = Folders; var next = await Task.Run(() => Transfer.Import(file, password, mine, places, tell));
            _store.ReplaceWith(next); Send(new { type = "transfer", done = true }); await Task.Delay(1500);
            Process.Start(new ProcessStartInfo(Environment.ProcessPath!, "--again") { UseShellExecute = false })?.Dispose(); Close();
        }
        catch (Exception ex) { Send(new { type = "transfer", failed = true }); throw new Exception(ex is IOException or UnauthorizedAccessException or InvalidDataException ? "The import stopped: " + ex.Message : ex.Message); }
        finally { _moving = false; }
    }

    // ---------- the menu over a running game ----------
    readonly Dictionary<string, (DateTime Since, Process? Own)> _on = new(); GameMenu? _menu; DateTime _combo; bool _comboUsed;
    readonly System.Windows.Threading.DispatcherTimer _comboWatch = new() { Interval = TimeSpan.FromMilliseconds(60) };
    IntPtr Me => new System.Windows.Interop.WindowInteropHelper(this).Handle;

    void GameOn(string id, Process? own)
    {
        _on[id] = (_on.TryGetValue(id, out var was) ? was.Since : DateTime.UtcNow, own); _ = CtHere(); ClipsCheck(); if (_comboWatch.IsEnabled) return;
        Gallery.RegisterHotKey(Me, 78, 0x4002, 0xC0); // Ctrl + `, only while a game is running
        if (_combo == default) _comboWatch.Tick += (_, _) => WatchCombo(); _combo = DateTime.MaxValue; _comboWatch.Start();
    }
    void GameOver(string id)
    {
        if (!_on.Remove(id, out var x)) return; _ = CtHere(); ClipsCheck(); if (_on.Count == 0) { _comboWatch.Stop(); Gallery.UnregisterHotKey(Me, 78); _menu?.Close(); }
        if (_games.TryGetValue(id, out var g)) _ = BackUp(g, x.Since.AddSeconds(-2));
    }
    void WatchCombo()
    {
        ClipsFollow();
        if ((Pads.Held() & (Pads.Start | Pads.Back)) != (Pads.Start | Pads.Back)) { _combo = DateTime.MaxValue; _comboUsed = false; return; }
        if (_combo == DateTime.MaxValue) _combo = DateTime.UtcNow; if (!_comboUsed && (DateTime.UtcNow - _combo).TotalMilliseconds > 450) { _comboUsed = true; OpenGameMenu(); }
    }

    /// <summary>The running game the window in front belongs to, so the menu never closes or covers something else.</summary>
    string? GameIn(int pid, string? exe) => _on.Keys.FirstOrDefault(id =>
    {
        if (!_games.TryGetValue(id, out var g)) return false; try { if (_on[id].Own is { HasExited: false } p && p.Id == pid) return true; } catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception) { }
        if (exe == null) return false; bool In(string? folder) => folder != null && exe.StartsWith(folder.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
        return id.StartsWith("steam:") ? exe.Contains(@"\steamapps\common\", StringComparison.OrdinalIgnoreCase) : g.Folders?.Any(In) == true || g.Rom != null && exe.Equals(SystemOf(g)?.Exe, StringComparison.OrdinalIgnoreCase) || Path.IsPathRooted(g.Target) && g.Target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && In(Path.GetDirectoryName(g.Target));
    });

    void OpenGameMenu(bool stuck = false)
    {
        if (_menu != null) { _menu.Leave("resume"); return; } var (window, pid, exe) = Gallery.FrontProgram();
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_FRONT") != null && _on.Values.FirstOrDefault().Own is { HasExited: false } only) { only.Refresh(); (window, pid) = (only.MainWindowHandle, only.Id); } // for tests, when something else holds the front
#endif
        if (GameIn(pid, exe) is not { } id || !_games.TryGetValue(id, out var g)) return;
        ShowGameMenu(id, g, window, pid, stuck);
    }
    void ShowGameMenu(string id, Game g, IntPtr window, int pid, bool stuck)
    {
        var min = (int)(DateTime.UtcNow - _on[id].Since).TotalMinutes; var info = min < 1 ? "Just started" : min < 60 ? $"Playing for {min} {(min == 1 ? "minute" : "minutes")}" : $"Playing for {min / 60} hr {min % 60} min";
        foreach (var b in Pads.Batteries().Where(b => b.Kind == "battery")) info += " · " + Pads.Words(b.Kind, b.Level).Replace("Battery", "Controller battery"); var menu = _menu = new GameMenu(window, g.Name, info, stuck, CtMenu(g)); menu.Closed += (_, _) => { if (_menu == menu) _menu = null; };
        menu.Picked += async what =>
        {
            if (what.StartsWith("ct:")) { _ctOver1 = (window, id); CtSend(new { type = "ctPick", id = what[3..], game = id }); }
            if (what == "shot") { await Task.Delay(400); await Screenshot(); }
            if (what == "quit") { OpenWindows.Close(window); for (var i = 0; i < 32 && OpenWindows.Alive(pid); i++) await Task.Delay(250); if (OpenWindows.Alive(pid) && _on.ContainsKey(id) && _menu == null) ShowGameMenu(id, g, window, pid, true); }
            if (what == "force") try { using var p = Process.GetProcessById(pid); if (GameIn(pid, OpenWindows.ExeOf(pid)) == id) p.Kill(); } catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { Toast($"{g.Name} couldn't be closed", true); }
        };
        menu.Open();
    }

    // ---------- emulators and PC versions of games: updating and removing ----------
    List<Program_> _programs = new(); bool _sorting, _checkAgain, _lookAgain;
    readonly System.Windows.Threading.DispatcherTimer _updates = new() { Interval = TimeSpan.FromHours(4) };

    object Programs() => _programs.OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase).Select(p => new { p.Id, p.Name, p.Kind, p.Repo, p.App, p.Systems, p.Version, p.Latest, p.Page, p.Update, p.Ended, p.Checked, p.Percent, p.Installer, auto = p.File_ != null, exe = p.Exe, folder = p.Exe == null ? null : Path.GetDirectoryName(p.Exe) }).ToList();
    void SendPrograms() => Send(new { type = "programs", list = Programs() });

    /// <summary>Works out what the user has and whether any of it needs an update, and tells them once about each new version.</summary>
    async Task CheckPrograms(bool again)
    {
        if (_sorting) { _checkAgain |= again || _programs.Count == 0; _lookAgain = true; return; }
        _sorting = true;
        try
        {
            if (!_batteries.IsEnabled) { _batteries.Tick += (_, _) => WatchBatteries(); _batteries.Start(); Pads.Changed += () => Dispatcher.BeginInvoke(SendGamepads); WatchBatteries(); }
            if (!_updates.IsEnabled) { _updates.Tick += async (_, _) => await CheckPrograms(true); _updates.Start(); }
            var added = _store.Emulators.ToList(); var kepts = _store.Updates.ToDictionary(x => x.Key, x => x.Value); var systems = _store.Systems.ToList(); var games = _games.Values.ToList(); var found = await Task.Run(() => Updates.Find(systems, games, added, kepts));
            foreach (var p in found) if (_programs.Find(x => x.Id == p.Id) is { } was) { (p.Version, p.Latest, p.Tag, p.Checked, p.File_, p.Percent) = (was.Version, was.Latest, was.Tag, was.Checked, was.File_, was.Percent); if (p.App?.StartsWith("steam:") != true) p.Update = was.Update; }
            _programs = found; SendPrograms();
            await Task.WhenAll(found.Where(p => p.Percent < 0).Select(p => Updates.Check(p, _store.Updates.GetValueOrDefault(p.Id), again)));
            if (_programs == found) SendPrograms();
            foreach (var p in found.Where(p => p.Update && p.Tag != null && _store.Updates.GetValueOrDefault(p.Id)?.Told != p.Tag))
            {
                if (!_store.Updates.TryGetValue(p.Id, out var kept)) _store.Updates[p.Id] = kept = new Kept();
                kept.Told = p.Tag; Notify("update", $"Update for {p.Name}", $"{(p.Latest is { Length: > 0 and < 20 } && char.IsDigit(p.Latest[0]) ? "Version " + p.Latest : "A new version")} is out", p.Kind == "port" ? p.App! : "programs");
            }
        }
        catch (Exception ex) { Debug.WriteLine(ex); }
        finally { _sorting = false; }
        if (_checkAgain) { _checkAgain = _lookAgain = false; await CheckPrograms(true); } else if (_lookAgain) { _lookAgain = false; await CheckPrograms(false); }
    }

    async Task ChangeRoms(string id)
    {
        if (_store.Systems.Find(x => x.Id == id) is not { } sys) return;
        string? to = null;
#if DEBUG
        to = Environment.GetEnvironmentVariable("WINII_PICK");
#endif
        if (to == null) { var d = new OpenFolderDialog { Title = $"Choose the folder with your {sys.Name} games" }; if (Directory.Exists(sys.Folder)) d.InitialDirectory = sys.Folder; if (d.ShowDialog(this) == true) to = d.FolderName; }
        if (to == null || (sys = _store.Systems.Find(x => x.Id == id)) == null) return;
        sys.Folder = to; _store.Save(); await Rescan();
        var n = _games.Values.Count(g => g.Group == "sys:" + id); Toast(n == 0 ? $"No {sys.Name} games were found in that folder" : $"{sys.Name} now has {n} {(n == 1 ? "game" : "games")}", n == 0);
    }

    // ---------- installing emulators and PC versions ----------
    readonly Dictionary<string, (string Name, int Percent)> _installing = new(); // by GitHub project, or by name

    void SendInstalls() => Send(new { type = "installs", list = _installing.Select(x => new { key = x.Key, name = x.Value.Name, percent = x.Value.Percent }) });

    /// <summary>A folder the user picks. Test builds can have it picked for them.</summary>
    string? AskFolder(string title, string test, string? start = null)
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable(test) is { } to) return to == "" ? null : to;
#endif
        var d = new OpenFolderDialog { Title = title }; if (Directory.Exists(start)) d.InitialDirectory = start; return d.ShowDialog(this) == true ? d.FolderName : null;
    }

    /// <summary>Downloads an emulator, or a PC version when title is the game it's for, into a folder the user picks. Only ones in Winii's own lists or the user's can be installed.</summary>
    async Task InstallProgram(string name, string repo, string title)
    {
        var emulator = title == ""; if (emulator) { if (RetroShop.HomeOf(name) is not { } at) throw new Exception("Winii doesn't know that emulator"); repo = at.StartsWith("http") ? "" : at; } else if (!Updates.IsPort(repo)) throw new Exception("Winii doesn't know that PC version");
        var key = repo == "" ? name : repo; if (_installing.ContainsKey(key)) { Toast($"{name} is already installing"); return; }
        _installing[key] = (name, 0); SendInstalls();
        try
        {
            if (await Installs.Find(name, repo == "" ? null : repo) is not { } file)
            {
                Toast($"There's no download of {name} Winii can install, so here's its page"); if ((emulator ? RetroShop.EmulatorSite(name) : RetroShop.PortSite(repo)) is { } page) HandTo(page); return;
            }
            string? home = null; // a setup program asks where by itself
            if (!Installs.IsSetup(file.Name)) { if (AskFolder($"Choose where to install {name}", "WINII_PICK") is not { } chosen) return; home = Installs.Room(chosen, name); }
            void At(int n) => Dispatcher.BeginInvoke(() => { if (_installing.TryGetValue(key, out var was) && n > was.Percent) { _installing[key] = (name, n); SendInstalls(); } });
            Toast($"Installing {name}…"); var (exe, setup) = await Installs.Install(file, home, name, emulator, At);
            if (setup != null) { await RunSetup(name, setup, emulator); return; }
            if (exe == null) { Toast($"{name} is in the folder you chose, but there's no program in it to start. Its instructions are there", true); HandTo(home!); return; }
            var id = exe.ToLowerInvariant(); _store.Updates[id] = new Kept { Tag = file.Tag == "" ? null : file.Tag, Told = file.Tag == "" ? null : file.Tag, Repo = repo == "" ? null : repo };
            if (emulator) _store.Emulators.Add(new Added { Exe = exe, Name = name, Repo = repo == "" ? null : repo, Home = home });
            else if (!_store.Custom.Any(c => c.Path.Equals(exe, StringComparison.OrdinalIgnoreCase))) _store.Custom.Add(new CustomGame { Id = "pc:" + Guid.NewGuid().ToString("N")[..10], Name = title.Length > 80 ? title[..80] : title, Path = exe });
            _store.Save(); await Rescan(); await CheckPrograms(false); Toast(emulator ? $"{name} is installed" : $"{title} is installed and in your library"); Send(new { type = "installed", name, exe, emulator });
        }
        catch (NoDownload) { Toast($"{name}'s site didn't give Winii the download, so here's its page"); if ((emulator ? RetroShop.EmulatorSite(name) : RetroShop.PortSite(repo)) is { } page) HandTo(page); }
        finally { _installing.Remove(key); SendInstalls(); }
    }

    async Task RunSetup(string name, string setup, bool emulator)
    {
        Toast($"Follow {name}'s setup window. It asks where to put it");
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_REAL") == null) { Toast($"Practice only: run {Path.GetFileName(setup)}"); return; }
#endif
        try { using var p = Process.Start(new ProcessStartInfo(setup) { UseShellExecute = true }); if (p != null) await p.WaitForExitAsync(); }
        catch (System.ComponentModel.Win32Exception) { throw new Exception($"{name}'s setup didn't open"); }
        PcApps.Forget(); await Rescan(); await CheckPrograms(false); try { Directory.Delete(Path.GetDirectoryName(setup)!, true); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        if (emulator && _programs.Find(x => x.Name == name && x.Exe != null) is { } p1) Send(new { type = "installed", name, exe = p1.Exe, emulator }); else if (!emulator) Toast($"If {name} isn't in Winii yet, choose Add apps in Settings");
    }

    async Task SendGitHub(string repo)
    {
        if (RetroShop.PortSite(repo) == null) return; void Give(Installs.Page p) => Send(new { type = "github", repo, page = new { about = p.About, readme = p.Readme, tag = p.Tag, version = RetroShop.Number(p.Tag) ?? p.Tag, notes = p.Notes, when = p.When } });
        var had = Installs.Known(repo); if (had != null) Give(had); if (await Installs.About(repo) is { } now) Give(now); else if (had == null) Send(new { type = "github", repo, error = "GitHub can't be reached right now" });
    }

    async Task AddEmulator()
    {
        string? exe = null;
#if DEBUG
        exe = Environment.GetEnvironmentVariable("WINII_PICKEXE");
#endif
        exe ??= PickFile("Choose the emulator's program", "Programs|*.exe"); if (exe == null) return;
        if (_programs.Any(p => p.Kind == "emulator" && exe.Equals(p.Exe, StringComparison.OrdinalIgnoreCase))) { Toast("That emulator is already in your list"); return; }
        var name = Updates.Which(exe) ?? Path.GetFileNameWithoutExtension(exe); _store.Emulators.RemoveAll(a => a.Exe.Equals(exe, StringComparison.OrdinalIgnoreCase)); _store.Emulators.Add(new Added { Exe = exe, Name = name }); _store.Save(); await CheckPrograms(false);
        Toast($"{name} is in your emulators"); Send(new { type = "installed", name, exe, emulator = true });
    }

    async Task AddShopEmulator(string link)
    {
        var m = System.Text.RegularExpressions.Regex.Match(link.Trim(), @"^(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9-]+)/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/?#].*)?$"); if (!m.Success) throw new Exception("That isn't a link to a GitHub project");
        var repo = m.Groups[1].Value + "/" + m.Groups[2].Value; if (RetroShop.EmulatorNames.FirstOrDefault(n => repo.Equals(RetroShop.HomeOf(n), StringComparison.OrdinalIgnoreCase)) is { } known) { Toast($"{known} is already in the shop"); return; }
        if (await Installs.About(repo) is not { } page) throw new Exception("GitHub can't be reached right now"); if (page is { Readme: "", About: "", Tag: "" }) throw new Exception("There's no GitHub project at that link");
        if (await Installs.Find("", repo) == null) throw new Exception("That project has no Windows download Winii can install");
        var name = m.Groups[2].Value; if (RetroShop.HomeOf(name) != null) name = $"{name} ({m.Groups[1].Value})"; _store.ShopEmulators.Add(new OwnEmulator { Name = name, Repo = repo }); _store.Save(); Toast($"{name} is in the shop now"); Send(new { type = "shopAdded", name, repo }); await RetroDo("emulators", new());
    }

    async Task KeepSystem(EmuSystem sys)
    {
        if (sys.Id == "") sys.Id = Guid.NewGuid().ToString("N")[..8]; _store.Systems.RemoveAll(s => s.Id == sys.Id); _store.Systems.Add(sys); _store.Save(); await Rescan();
        var n = _games.Values.Count(g => g.Group == "sys:" + sys.Id); Toast(n == 0 ? $"{sys.Name} added, but no matching games are in that folder" : $"{sys.Name} added with {n} {(n == 1 ? "game" : "games")}", n == 0);
    }

    // After installing: only the ROM folder is left to ask for
    async Task SetUpEmulator(EmuSystem sys)
    {
        if (!File.Exists(sys.Exe) || !sys.Args.Contains('{')) return; if (AskFolder($"Choose the folder with your {sys.Name} games", "WINII_PICKROMS") is not { } folder) return;
        sys.Id = ""; sys.Folder = folder; if (_store.Systems.Any(s => s.Name.Equals(sys.Name, StringComparison.OrdinalIgnoreCase))) sys.Name = $"{sys.Name} ({Updates.Which(sys.Exe) ?? Path.GetFileNameWithoutExtension(sys.Exe)})"; await KeepSystem(sys);
    }

    async Task RescanRoms(string id)
    {
        var systems = _store.Systems.Where(s => s.Exe.Equals(id, StringComparison.OrdinalIgnoreCase)).ToList(); if (systems.Count == 0) return; if (systems.Find(s => !Directory.Exists(s.Folder)) is { } gone) throw new Exception($"The {gone.Name} ROM folder isn't there anymore. Choose a new one");
        var groups = systems.Select(s => "sys:" + s.Id).ToHashSet(); var had = _games.Values.Where(g => groups.Contains(g.Group)).Select(g => g.Id).ToHashSet(); await Rescan(); var now = _games.Values.Where(g => groups.Contains(g.Group)).ToList(); var fresh = now.Count(g => !had.Contains(g.Id));
        Toast(fresh > 0 ? $"Found {fresh} new {(fresh == 1 ? "game" : "games")}. {now.Count} in all" : now.Count == 0 ? "No games were found in that ROM folder" : $"No new games. All {now.Count} are already here", now.Count == 0);
    }

    async Task UpdateProgram(string id)
    {
        if (_programs.Find(x => x.Id == id) is not { Percent: < 0 } p) return;
        if (p.File_ == null && p.Exe != null && !p.Installer) p.File_ = await Installs.FromSite(p.Name);
        if (p.File_ == null || p.Exe == null) { if (p.Page == null) throw new Exception($"Winii doesn't know where {p.Name} is updated"); Toast($"{p.Name} is updated from its own page"); HandTo(p.Page); return; }
        p.Percent = 0; SendPrograms(); var tag = p.Tag;
        try
        {
            await Updates.Install(p, n => Dispatcher.BeginInvoke(() => { if (_programs.Find(x => x.Id == id) is { } now && n < 100 && n >= now.Percent + 4) { now.Percent = n; SendPrograms(); } }));
            _store.Updates[id] = new Kept { Tag = tag, Told = tag, Repo = _store.Updates.GetValueOrDefault(id)?.Repo }; _store.Save(); Toast($"{p.Name} is up to date");
        }
        catch (Exception ex) { Toast($"{p.Name} wasn't updated. {ex.Message}", true); }
        finally { foreach (var x in _programs.Where(x => x.Id == id)) x.Percent = -1; await CheckPrograms(false); SendPrograms(); }
    }

    async Task RemoveProgram(string id)
    {
        if (_programs.Find(x => x.Id == id) is not { Kind: "emulator", Percent: < 0 } p) return;
        if (p.Installer) { await Uninstall(p.App!); return; }
        var others = _store.Systems.Select(s => s.Folder).Concat(_programs.Where(x => x != p && x.Exe != null).Select(x => x.Exe!)).Concat(_store.Custom.Select(c => c.Path)).Where(x => x != "");
        var folder = Updates.FolderToRemove(p, others); await Task.Run(() => Updates.Remove(p, folder));
        if (Directory.Exists(folder)) throw new Exception($"{p.Name} wasn't uninstalled");
        foreach (var s in _store.Systems.Where(s => s.Exe.Equals(p.Exe, StringComparison.OrdinalIgnoreCase)).ToList()) { foreach (var w in _store.Widgets.Where(w => w.Tab == "sys:" + s.Id).ToList()) DropWidget(w); _store.Systems.Remove(s); _store.Orders.Remove("sys:" + s.Id); _store.Folders.Remove("sys:" + s.Id); }
        _store.Emulators.RemoveAll(a => a.Exe.Equals(p.Exe, StringComparison.OrdinalIgnoreCase)); _store.Updates.Remove(id); _store.Save(); await Rescan(); Toast($"{p.Name} is in the Recycle Bin");
    }

    async Task WatchDownloads()
    {
        if (_watching) return;
        _watching = true;
        try
        {
            var (queue, installed) = await Task.Run(Downloads.Read);
            foreach (var d in _queue) if (!queue.Any(q => q.Id == d.Id) && installed.Contains(d.Id)) Notify("download", "Finished downloading", d.Name, d.Id);
            if (!queue.SequenceEqual(_queue)) { _queue = queue; Send(new { type = "downloads", list = queue }); }
            // Something was installed or removed, or started or stopped needing an update
            if (_installed != null && !_installed.SetEquals(installed)) { PcApps.Forget(); await Rescan(); }
            _installed = installed;
        }
        catch (Exception ex) { Debug.WriteLine(ex); }
        finally { _watching = false; }
    }

    // ---------- shop ----------

    async Task ShopPage(string store, string view, string arg)
    {
        try
        {
            object data = store == "gog" ? view switch { "shelf" => await GogStore.Shelf(arg), "search" => await GogStore.Search(arg), _ => await GogStore.Details(arg) } : store is "microsoft" or "xbox" ? view switch { "shelf" => await MsStore.Shelf(store == "xbox", arg), "search" => await MsStore.Search(store == "xbox", arg), _ => MsStore.Details(store == "xbox", arg) } : view switch { "shelf" => await Shop.Shelf(arg), "search" => await Shop.Search(arg), "game" => await Shop.Details(arg), _ => await Shop.EpicFree() };
            Send(new { type = "shop", store, view, arg, data });
        }
        catch (ArtSiteException ex) { Send(new { type = "shop", store, view, arg, error = ex.Message }); }
    }

    async Task RetroDo(string op, JsonObject m)
    {
        string S(string k) => m[k]?.GetValue<string>() ?? "";
        if (op == "get") { if (RetroShop.EmulatorSite(S("name")) is { } page) HandTo(page); return; }
        if (op == "port") { if (RetroShop.PortSite(S("name")) is { } newest) HandTo(newest); return; }
        if (op == "emulators")
        {
            object List(List<EmulatorPage> all) => all.OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase).Select(e => new { name = e.Name, version = e.Version, repo = RetroShop.HomeOf(e.Name) is { } home && !home.StartsWith("http") ? home : null, own = RetroShop.Own.Any(o => o.Name == e.Name) }).ToList();
            Send(new { type = "retro", op, all = List(RetroShop.Emulators()), done = false }); Send(new { type = "retro", op, all = List(await RetroShop.Latest()), done = true }); return;
        }
        var console = S("console");
        try
        {
            if (op == "games") Send(new { type = "retro", op, console, games = (await RetroShop.Games(console)).Select(g => new Dictionary<string, object?> { ["Name"] = g.Name, ["File"] = g.File, ["Year"] = g.Year, ["By"] = g.By, ["Kind"] = g.Kind, ["Art"] = g.Art }) });
            if (op == "about") Send(new { type = "retro", op, file = S("file"), text = await RetroShop.About(S("name"), console, S("year")) });
        }
        catch (ArtSiteException ex) { Send(new { type = "retro", op, console, file = S("file"), games = Array.Empty<object>(), error = ex.Message }); }
    }

    // Hands something to another program. Test builds only say what they would have opened
    async void HandTo(string what, IntPtr there = default, string? family = null, string args = "")
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_REAL") == null) { Toast($"Practice only: {(there == default ? "open" : "switch to")} {what} {args}".TrimEnd()); return; }
#endif
        if (there != default && OpenWindows.Switch(there)) return;
        try
        {
            // Store apps get the link directly. The usual way leaves an empty "Pick an app" window behind
            if (family != null && await Windows.System.Launcher.LaunchUriAsync(new Uri(what), new Windows.System.LauncherOptions { TargetApplicationPackageFamilyName = family })) return;
            Process.Start(new ProcessStartInfo(what, args) { UseShellExecute = true, WorkingDirectory = Path.IsPathRooted(what) && File.Exists(what) ? Path.GetDirectoryName(what)! : "" });
        }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or FileNotFoundException or COMException) { Toast("Windows couldn't open that", true); }
    }
    void OpenShop(string store, string id) { if (AppLinks.Store(store, id) is { } address) HandTo(address, default, store == "microsoft" ? "Microsoft.WindowsStore_8wekyb3d8bbwe" : store == "xbox" ? "Microsoft.GamingApp_8wekyb3d8bbwe" : null); }
    async Task OpenApp(string name)
    {
        if (name == "files") { HandTo("explorer.exe", AppLinks.Explorer()); return; }
        if (name is not ("discord" or "nvidia" or "amd") || !AppLinks.Installed().TryGetValue(name, out var run)) return;
        var there = name == "discord" ? (await Task.Run(OpenWindows.List)).FirstOrDefault(o => "Discord.exe".Equals(Path.GetFileName(o.Exe), StringComparison.OrdinalIgnoreCase)) : null;
        HandTo(run, there?.Handle ?? default);
    }

    async Task FindArt(string id, string kind)
    {
        if (!_games.TryGetValue(id, out var g)) return;
        var items = new List<ArtItem>(); string? match = null, error = null;
        try
        {
            if (await _site.Match(g, strict: false) is { } found)
            {
                match = found.Name;
                items = kind == "logo" ? await _site.Logos(found.Path) : kind == "banner" ? await _site.Banners(found.Path) : await _site.BoxArt(found.Path);
            }
        }
        catch (ArtSiteException ex) { error = ex.Message; }
        foreach (var i in items) _offered.Add(i.Url);
        Send(new { type = "artFound", id, kind, match, items, error });
    }

    /// <summary>Finds box art, a logo and a banner online for every game, except where the user has chosen their own.</summary>
    async Task FillMissingArt(bool everything = false)
    {
        if (_filling || _site.Key == null) return;
        _filling = true; string? problem = null; int at = 0, found_ = 0;
        try
        {
            var games = _games.Values.Where(g => g.Group != "apps" && (everything || g.Installed)).ToList();
            foreach (var g in games)
            {
                if (_scanning && !everything) return; // the user asked for a full scan, which takes over
                at++; if (everything) Send(new { type = "scan", at, total = games.Count });
                var meta = _store.Meta(g.Id);
                if (meta.NoAutoArt || meta.Hidden) continue;
                // A picture the user keeps beside an emulator game counts as their choice.
                bool needBox = !meta.ArtTried && meta.Art == null && !(g.Rom != null && g.Art.ContainsKey("cover")),
                     needLogo = !meta.LogoTried && meta.Logo == null && meta.TopLogo == null, needBanner = !meta.BannerTried && meta.Banner == null,
                     untitled = !meta.TitleChecked && meta is { ArtTried: true, Art: not null, Logo: not null };
                if (!needBox && !needLogo && !needBanner && !untitled) continue;
                await Task.Delay(300); // go easy on their site
                string? box = null, logo = null, banner = null;
                try
                {
                    if (await _site.Match(g, strict: true) is { } found)
                    {
                        async Task<string?> Take(ArtItem? pick)
                        {
                            try { return pick == null ? null : await _site.Download(pick.Url, ArtDir); }
                            catch (ArtSiteException ex) when (!ex.Stop) { return null; }
                        }
                        if (needBox || (untitled && await IsUntitledPick(found.Path, meta.Art!))) box = await Take(await _site.TitledBox(found.Path));
                        if (needLogo) logo = await Take((await _site.Logos(found.Path)).FirstOrDefault());
                        if (needBanner) banner = await Take((await _site.Banners(found.Path)).FirstOrDefault());
                    }
                }
                catch (ArtSiteException ex) { problem = ex.Message; DeleteCopy(box); DeleteCopy(logo); DeleteCopy(banner); return; } // offline, bad key or too busy: try again next time
                if (box != null || logo != null || banner != null) found_++;
                // The user may have picked or restored something while this was downloading.
                if (_store.Meta(g.Id) != meta || meta.NoAutoArt) { DeleteCopy(box); DeleteCopy(logo); DeleteCopy(banner); continue; }
                if (needBox && meta.Art != null) DeleteCopy(box); else if (box != null) { DeleteCopy(meta.Art); meta.Art = box; }
                if (meta.Logo != null) DeleteCopy(logo); else if (logo != null) meta.TopLogo = logo;
                if (meta.Banner != null) DeleteCopy(banner); else if (banner != null) meta.Banner = banner;
                meta.ArtTried = meta.LogoTried = meta.BannerTried = meta.TitleChecked = true;
                if (_games.TryGetValue(g.Id, out var now)) ApplyOwnArt(now);
                SaveAndSend();
            }
        }
        finally
        {
            _filling = false;
            if (everything)
            {
                Send(new { type = "scan", at = 0, total = 0 });
                Toast(problem != null ? $"The scan stopped: {problem}" : found_ == 0 ? "Scan finished. Nothing new was found" : $"Scan finished. Added art to {found_} {(found_ == 1 ? "game" : "games")}", problem != null);
            }
        }
    }

    /// <summary>Looks again for every game's missing art, including games that aren't installed.</summary>
    async Task ScanArt()
    {
        if (_scanning) return;
        if (_site.Key == null) throw new Exception("Connect SteamGridDB in Settings first");
        _scanning = true;
        try
        {
            while (_filling) await Task.Delay(100);
            foreach (var g in _games.Values) { var m = _store.Meta(g.Id); m.ArtTried = m.LogoTried = m.BannerTried = false; }
            await FillMissingArt(everything: true);
        }
        finally { _scanning = false; }
    }

    /// <summary>
    /// Earlier versions chose box art without a title and put the logo over it. Icons no longer have logos, so those need
    /// a titled one. Comparing with the site's picture makes sure nothing the user chose gets replaced.
    /// </summary>
    async Task<bool> IsUntitledPick(string path, string current)
    {
        if (!File.Exists(current) || await _site.UntitledBox(path) is not { } pick) return false;
        string? copy = null;
        try { copy = await _site.Download(pick.Url, ArtDir); return File.ReadAllBytes(copy).AsSpan().SequenceEqual(File.ReadAllBytes(current)); }
        catch (ArtSiteException ex) when (!ex.Stop) { return false; }
        finally { DeleteCopy(copy); }
    }

    void ApplyOwnArt(Game g)
    {
        var meta = _store.Metas.GetValueOrDefault(g.Id);
        if (File.Exists(meta?.Banner)) g.Art["banner"] = meta.Banner;
        if (File.Exists(meta?.Art)) g.Art["box"] = meta.Art;
        if (File.Exists(meta?.Logo)) g.Art["logo"] = g.Art["ownlogo"] = meta.Logo;
        else if (File.Exists(meta?.TopLogo)) g.Art["logo"] = g.Art["toplogo"] = meta.TopLogo;
    }

    void SaveAndSend() { _store.Save(); SendState(); }

    /// <summary>Whether the country chosen in Windows is the US or one of its territories.</summary>
    static bool InUS
    {
        get
        {
            string? at = null;
#if DEBUG
            at = Environment.GetEnvironmentVariable("WINII_REGION");
#endif
            try { at ??= Windows.System.UserProfile.GlobalizationPreferences.HomeGeographicRegion; } catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { }
            return (string.IsNullOrEmpty(at) ? Shop.Country : at) is "US" or "PR" or "GU" or "VI" or "AS" or "MP" or "UM";
        }
    }

    void SendState() => Send(new
    {
        type = "state",
        settings = _store.Settings,
        systems = _store.Systems,
        groups = _store.Groups,
        orders = _store.Orders,
        picks = _store.Picks,
        folders = _store.Folders,
        artKey = _site.Key != null,
        steamKey = _library.Key != null,
        notes = _store.Notes, events = _store.Events,
        downloads = _queue, programs = Programs(),
        widgets = _store.Widgets, discordApp = _store.DiscordApp, screens = _screens, apps = AppLinks.Installed().Keys,
        spotifyApp = _store.SpotifyApp, spotify = _store.SpotifyRefresh != null, spotifyOrder = _store.SpotifyOrder,
        retroUser = _retro.Connected ? _retro.User : null,
        tabs = _store.Tabs,
        startup = Startup.On, inUS = InUS, me = MyVersion,
        songs = Songs().Select(f => new { file = f, url = f == OwnMusic ? null : $"/music/{Uri.EscapeDataString(f)}?v={File.GetLastWriteTimeUtc(Path.Combine(MusicDir, f)).Ticks}" }),
        games = _games.Values.Select(g =>
        {
            var meta = _store.Metas.GetValueOrDefault(g.Id) ?? new Meta();
            return new
            {
                g.Id, g.Name, g.Original, g.Source, g.Group, meta.Fav, meta.Hidden, meta.Count, meta.Last, recent = Math.Max(meta.Last, SteamHours.LastPlayed.GetValueOrDefault(g.Id)),
                installed = g.Installed, remove = g.Group != "apps" || g.PartOfWindows ? null : g.Package != null ? "store" : g.Remover != null ? "program" : "settings", remover = g.RemoverName, update = g.NeedsUpdate, rom = g.Rom != null,
                minutes = !g.Installed ? g.Minutes : g.Group == "steam" ? SteamHours.Minutes.GetValueOrDefault(g.Id) : meta.Seconds / 60,
                custom = g.Id.StartsWith("pc:"),
                art = g.Art.ToDictionary(a => a.Key, a => a.Value.StartsWith("https://") ? a.Value : $"/art/{Uri.EscapeDataString(g.Id)}/{a.Key}?v={(a.Value.StartsWith("shell:") ? 0 : File.GetLastWriteTimeUtc(a.Value).Ticks)}")
            };
        })
    });

    void Launch(string id, params string[] more)
    {
        if (!_games.TryGetValue(id, out var g) || !g.Installed) return;
        try
        {
            if (g.Rom != null && _played.Add(id)) _ = Remember(g); // so anything earned from here on counts as new
            var how = g.StartInfo(); for (var i = 0; i < more.Length; i++) how.ArgumentList.Insert(i, more[i]); var p = Process.Start(how);
            var meta = _store.Meta(id);
            meta.Count++; meta.Last = DateTimeOffset.Now.ToUnixTimeMilliseconds();
            SaveAndSend();
            // Discord spots most PC games by itself, so only emulator games are named here.
            if (g.Rom != null && p != null) { _emulating = id; _discord.SetActivity(g.Name, g.Source, DateTimeOffset.Now); }
            else if (g.Group != "apps") _discord.SetActivity(null, null, null);
            if (g.Group is not ("steam" or "apps")) _timer.Start(id, g.Folders == null ? p : null, g.Folders);
            // The screensaver stays on this game until it closes. Steam says itself which game is running
            var own = p != null && !g.Target.Contains("://") && !g.Target.StartsWith("shell:") ? p : null; Func<bool>? steam = id.StartsWith("steam:") ? () => Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "RunningAppID", 0) is int now && now.ToString() == id[6..] : null;
            if (g.Group != "apps") GameOn(id, own); _held.Start(id, g.Folders == null ? own : null, g.Folders, steam); Send(new { type = "gameBegan", id, known = steam != null || g.Folders != null || own != null });
            // Programs we start ourselves can be watched, so come back when they close.
            if (p != null && g.Folders == null && !g.Target.Contains("://") && !g.Target.StartsWith("shell:"))
            {
                try
                {
                    p.EnableRaisingEvents = true;
                    p.Exited += (_, _) => Dispatcher.Invoke(async () => { if (_emulating == id) { _emulating = null; Browsing(); } await _timer.Tick(); Send(new { type = "gameClosed" }); Activate(); });
                }
                catch (Exception ex) { Debug.WriteLine(ex); } // elevated games can't be watched
            }
        }
        catch (Exception ex)
        {
            Send(new { type = "gameClosed" });
            Toast($"{g.Name} didn't start: {ex.Message}", true);
        }
    }

    WindowState? _beforeFilm;
    /// <summary>A video's full screen covers the whole display, and the window goes back to how it was afterwards.</summary>
    void FilmFull(bool on)
    {
        if (on && !_full) { _beforeFilm = WindowState; SetFullscreen(true); }
        else if (!on && _beforeFilm is { } before) { _beforeFilm = null; SetFullscreen(false); WindowState = before; }
    }

    void SetFullscreen(bool on)
    {
        if (on == _full) return;
        _full = on;
        WindowState = WindowState.Normal; // must leave Maximized first or the taskbar stays visible
        WindowStyle = on ? WindowStyle.None : WindowStyle.SingleBorderWindow;
        ResizeMode = on ? ResizeMode.NoResize : ResizeMode.CanResize;
        if (on) WindowState = WindowState.Maximized;
    }
}
