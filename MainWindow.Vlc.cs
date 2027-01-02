using System.IO;
using System.Text.Json.Nodes;

namespace Winii;

// Gallery and Chatii videos, played with VLC's engine
public partial class MainWindow
{
    readonly Dictionary<string, (string Role, Vlc? Player)> _vlc = new();

    async Task VlcDo(string op, string id, JsonObject m)
    {
        if (op == "open")
        {
            if (!Guid.TryParseExact(id, "N", out _) || _vlc.ContainsKey(id)) return; var role = _from.Value is { } who && _extras.ContainsKey(who) ? who : "main";
            string? file = m["photo"]?.ToString() is { } photo ? Gallery.Find(photo) : m["chatii"]?.ToString() is { } msg ? CtFile(msg) : null; _vlc[id] = (role, null); Vlc.About? a = null;
            try
            {
                if (file == null) throw new FileNotFoundException(); a = await Vlc.Look(file); var page = role == "main" ? Web.CoreWebView2 : _extras.GetValueOrDefault(role)?.Web.CoreWebView2;
                if (page == null || !_vlc.ContainsKey(id)) { _vlc.Remove(id); Vlc.Drop(a.Media); return; } // closed while it was opening
                _vlc[id] = (role, new Vlc(a, page, _env!, id));
            }
            catch (Exception ex) { App.Note(ex); if (a != null) Vlc.Drop(a.Media); _vlc.Remove(id); Send(new { type = "vlcFailed", id, text = ex is LibVLCSharp.Shared.VLCException or DllNotFoundException ? "VLC couldn't start, so this video can't play" : "Winii can't open this video" }); }
            return;
        }
        if (op == "close") { VlcClose(id); return; }
        if (!_vlc.TryGetValue(id, out var v) || v.Player is not { } p) return;
        switch (op)
        {
            case "play": p.Play(); break;
            case "pause": p.Pause(); break;
            case "seek": p.Seek((double)m["to"]!); break;
            case "volume": p.Volume((int)(double)m["loud"]!, m["muted"]?.GetValue<bool>() == true); break;
            case "rate": p.Rate((float)(double)m["speed"]!); break;
        }
    }
    void VlcClose(string id) { if (_vlc.Remove(id, out var v)) v.Player?.Close(go => Dispatcher.InvokeAsync(go)); }
    void VlcCloseFor(string? role) { foreach (var id in _vlc.Where(x => role == null || x.Value.Role == role).Select(x => x.Key).ToList()) VlcClose(id); }
}
