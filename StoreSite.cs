using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Input;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Winii;

/// <summary>Steam's and Epic's own store websites, shown inside the frame the shop draws. The user signs in and pays on their sites; Winii never sees it.</summary>
public partial class MainWindow
{
    WebView2? _site2;

    /// <summary>The addresses each store may use inside the frame, including its own sign-in pages.</summary>
    static readonly Dictionary<string, string[]> Sites = new()
    {
        ["steam"] = new[] { "steampowered.com", "steamcommunity.com" }, ["epic"] = new[] { "epicgames.com" }, ["gog"] = new[] { "gog.com" },
        ["steamchat"] = new[] { "steamcommunity.com", "login.steampowered.com" },
        ["microsoft"] = new[] { "microsoft.com", "live.com", "microsoftonline.com" }, ["xbox"] = new[] { "xbox.com", "microsoft.com", "live.com", "microsoftonline.com" }
    };
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);

    async void ShowStore(string store, string id)
    {
        if (_site2 != null) { Root.Children.Remove(_site2); _site2.Dispose(); _site2 = null; if (store == "") Web.Focus(); }
        if (_env == null || !Sites.TryGetValue(store, out var hosts) || !id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')) return;
        var home = store switch
        {
            "steam" => "https://store.steampowered.com/" + (id == "" ? "" : $"app/{id}/"),
            "steamchat" => "https://steamcommunity.com/chat/",
            "gog" => "https://www.gog.com/en/" + (id == "" ? "" : "game/" + id),
            "microsoft" => "https://apps.microsoft.com/" + (id == "" ? "" : $"detail/{id}") + $"?hl=en-US&gl={Shop.Country}",
            "xbox" => "https://www.xbox.com/en-US/games/" + (id == "" ? "browse" : $"store/game/{id}"),
            _ => "https://store.epicgames.com/en-US/" + (id == "" ? "" : "p/" + id)
        };
        var site = _site2 = new WebView2 { DefaultBackgroundColor = System.Drawing.Color.White };
        PlaceStore(); Root.Children.Add(site);
        try
        {
            await site.EnsureCoreWebView2Async(_env);
            if (_site2 != site) return; // closed while it was opening
            // Windows puts the newer of two web views behind the first one, so lift it to the top
            SetWindowPos(site.Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); // keep size and place, don't steal focus
            bool Ours(string address) => Uri.TryCreate(address, UriKind.Absolute, out var u) && (u.Scheme == "about" || (u.Scheme == "https" &&
                hosts.Any(h => u.Host == h || u.Host.EndsWith("." + h))));
            var core = site.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false; core.Settings.IsStatusBarEnabled = false;
            core.NavigationStarting += (_, e) => { if (!Ours(e.Uri)) { e.Cancel = true; OpenOutside(e.Uri); } };
            core.NewWindowRequested += (_, e) => { e.Handled = true; if (Ours(e.Uri) && store != "steamchat") core.Navigate(e.Uri); else OpenOutside(e.Uri); };
            core.LaunchingExternalUriScheme += (_, e) => { e.Cancel = true; OpenOutside(e.Uri); };
            core.NavigationCompleted += (_, e) => { if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) Toast((store == "steamchat" ? "Steam Chat" : "The store") + " didn't load. Check your connection", true); };
            site.KeyDown += (_, e) => { if (e.Key == Key.Escape) { e.Handled = true; Send(new { type = "siteClosed" }); } };
            core.Navigate(home);
        }
        catch (Exception ex) when (ex is InvalidOperationException or COMException) { Debug.WriteLine(ex); }
    }

    /// <summary>Other sites open in the user's browser, and the stores' own app links open Steam or the Epic launcher.</summary>
    static void OpenOutside(string address)
    {
        if (Uri.TryCreate(address, UriKind.Absolute, out var u) && (u.Scheme == "https" || u.Scheme == "steam" || u.Scheme is "com.epicgames.launcher" or "ms-windows-store" or "msxbox" or "goggalaxy")) Open(address);
    }

    /// <summary>Lines up with the frame in shop.css, whose sizes follow the window the same way.</summary>
    void PlaceStore()
    {
        if (_site2 == null) return;
        var rem = Math.Min(Root.ActualWidth * 0.0125, Root.ActualHeight * 0.02222);
        _site2.Margin = new Thickness(2.4 * rem, 6.4 * rem, 2.4 * rem, 5 * rem);
    }
}
