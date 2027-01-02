using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace Winii;

/// <summary>Chatii inside Winii: its messages, files, notifications, the call overlay and playing together.</summary>
public partial class MainWindow
{
    static readonly string CtDir = Path.Combine(Store.Dir, "chatii"), CtSent = Path.Combine(CtDir, "sent"), CtVoices = Path.Combine(CtDir, "voice"), CtStars = Path.Combine(CtDir, "stars"), CtIndex = Path.Combine(CtDir, "files.json");
    readonly Chatii _ct = new(); readonly SemaphoreSlim _ctTurn = new(1, 1), _ctSignals = new(1, 1);
    Dictionary<string, string> _ctFiles = new(); // message -> "g:" a gallery picture, "s:" one I sent, "v:" a voice message, "d:" a file I saved, "x" opened once, "?" not what it said it was
    readonly Dictionary<string, byte[]> _ctOnce = new(); // open right now, never saved
    (IntPtr Window, string Game) _ctOver1; // the game Chatii's menu was last opened over
    JsonObject? _ctHome; string _ctRoom = ""; JsonArray _ctMenu = new();
    readonly Dictionary<string, string> _ctNoted = new(); // chat -> the message its note is about

    void StartChatii()
    {
        try { if (File.Exists(CtIndex)) _ctFiles = JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(CtIndex)) ?? new(); } catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { }
        _ct.Refresh = ArtSite.Unlock(_store.ChatiiRefresh);
        _ct.RefreshChanged = token => Dispatcher.InvokeAsync(() => { _store.ChatiiRefresh = token == null ? null : ArtSite.Lock(token); _store.Save(); });
        _ct.Heard = (what, body) => Dispatcher.InvokeAsync(async () => { try { await CtHeard(what, body); } catch (ChatiiException ex) { Debug.WriteLine(ex); } });
        _ct.Start();
        var beat = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(60) }; beat.Tick += async (_, _) => { if (!_ct.Connected) return; await CtHere(); if (IsActive) try { await CtSendHome(); } catch (ChatiiException ex) { Debug.WriteLine(ex); } }; beat.Start(); // friends who just close Winii don't say so, so look again now and then
    }
    readonly SemaphoreSlim _ctHereTurn = new(1);
    /// <summary>Tells Chatii you're here, your status and your game. One at a time, so an older answer can't undo turning on invisible. While invisible the game isn't sent at all.</summary>
    async Task CtHere(bool tell = false)
    {
        if (_ct.Refresh == null) return; await _ctHereTurn.WaitAsync();
        try
        {
            bool On(string k) => _store.Settings[k] is JsonValue v && v.TryGetValue(out bool on) && on;
            var mode = On("ctInvisible") ? "invisible" : On("dnd") ? "dnd" : "online";
            var game = mode == "invisible" ? null : _on.OrderByDescending(x => x.Value.Since).Select(x => _games.GetValueOrDefault(x.Key)).FirstOrDefault(g => g != null && !_store.Meta(g.Id).Hidden)?.Name;
            await _ct.Do("here", new() { ["mode_in"] = mode, ["playing_in"] = game });
        }
        catch (ChatiiException ex) { Debug.WriteLine(ex); if (tell) Toast("Chatii didn't get your new status yet. Winii will keep trying", true); }
        finally { _ctHereTurn.Release(); }
    }
    void CtSend(object what) => SendTo("main", JsonSerializer.Serialize(what, Store.Json));
    void CtKeep(string id, string where) { _ctFiles[id] = where; Directory.CreateDirectory(CtDir); File.WriteAllText(CtIndex + ".tmp", JsonSerializer.Serialize(_ctFiles)); File.Move(CtIndex + ".tmp", CtIndex, true); }
    string CtName(string? id) => (_ctHome?["people"] as JsonArray)?.FirstOrDefault(p => p!["id"]!.ToString() == id)?["name"]?.ToString() ?? "Someone";

    async Task CtHeard(string what, JsonObject b)
    {
        switch (what)
        {
            case "connected": await CtHere(); await CtSendHome(); CtSend(new { type = "ctLink", on = true }); await CtCatchUp(); break;
            case "lost": CtSend(new { type = "ctLink", on = false }); break;
            case "signedOut": _ctHome = null; Toast("You were signed out of Chatii"); CtSend(new { type = "chatii", signedIn = false }); break;
            case "home":
                await CtSendHome(); var who = b["who"]?.ToString();
                if (b["why"]?.ToString() == "asks") CtNote(CtName(who), "Wants to be friends on Chatii", "friends"); if (b["why"]?.ToString() == "accepted") CtNote(CtName(who), "You're friends on Chatii now", "friends"); break;
            case "signal": CtSend(new { type = "ctSignal", from = b["from"]?.ToString(), room = b["room"]?.ToString(), data = b["data"] }); break;
            case "edited" or "react" or "pinned" or "seen" or "typing" or "unsaid":
                CtSend(new { type = "ctEvent", what, b }); if (what is "edited" or "unsaid") { if (what == "unsaid") CtGone(b["id"]!.ToString(), b["room"]!.ToString()); await CtSendHome(); } break;
            case "post": CtNote(CtName(b["who"]?.ToString()), b["why"]?.ToString() == "like" ? "Liked your post" : "Commented: " + b["text"], "post:" + b["id"]); CtSend(new { type = "ctEvent", what, b }); break;
            case "message":
                var mine = b["sender"]?.ToString() == _ct.Me; var room = b["room"]!.ToString(); CtSend(new { type = "ctMessage", m = CtDress(b) });
                if (!mine)
                {
                    var group = (_ctHome?["rooms"] as JsonArray)?.FirstOrDefault(r => r!["id"]!.ToString() == room);
                    if ((room != _ctRoom || !IsActive) && (bool?)group?["muted"] != true)
                    {
                        _ctNoted[room] = b["id"]!.ToString(); var name = CtName(b["sender"]?.ToString());
                        CtNote(group?["kind"]?.ToString() == "group" ? $"{name} in {group["name"]}" : name, CtWords(b), room);
                    }
                    if (b["file"] != null) await CtReceive(b);
                }
                break;
        }
    }
    static string CtWords(JsonObject m) => m["body"]?.ToString() is { Length: > 0 } t ? t : m["drawing"] != null ? "Sent a drawing" : (bool?)m["once"] == true ? "Sent a view-once picture" : CtPlain(m) ? "Sent a file: " + m["file_name"] : CtVoice(m) ? "Sent a voice message" : m["file_type"]?.ToString().StartsWith("video") == true ? "Sent a video" : "Sent a picture";
    static bool CtVoice(JsonObject m) => m["file_type"]?.ToString().StartsWith("audio/") == true;
    /// <summary>A file that isn't a picture, video or voice message. It's only saved when someone asks for it.</summary>
    static bool CtPlain(JsonObject m) => m["file"] != null && !Regex.IsMatch(m["file_type"]?.ToString() ?? "", "^(image|video|audio)/");
    /// <summary>A message was deleted, so its note goes too, and the copy kept here if I sent it. Pictures already saved to the gallery stay.</summary>
    void CtGone(string id, string room)
    {
        if (_ctNoted.GetValueOrDefault(room) == id && _store.Notes.RemoveAll(n => n.Kind == "chatii" && n.Target == room) > 0) SaveAndSend();
        if (_ctFiles.GetValueOrDefault(id) is { Length: > 2 } at && (at[0] is 's' or 'v')) { try { if (CtFile(id) is { } f) File.Delete(f); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } CtKeep(id, "x"); }
    }
    /// <summary>One note for each chat, with the newest message.</summary>
    void CtNote(string title, string text, string target) { _store.Notes.RemoveAll(n => n.Kind == "chatii" && n.Target == target && target != "friends"); Notify("chatii", title, text, target); }

    async Task CtSendHome()
    {
        if (_ct.Refresh == null) { _ctHome = null; CtSend(new { type = "chatii", signedIn = false }); return; }
        _ctHome = await _ct.Do("home") as JsonObject; CtSend(new { type = "chatii", signedIn = true, link = _ct.Connected, home = _ctHome });
    }

    /// <summary>Adds where this computer has the message's file.</summary>
    JsonObject CtDress(JsonObject m)
    {
        var o = (JsonObject)m.DeepClone(); if (o["file"] == null) return o; string id = o["id"]!.ToString(); var mine = o["sender"]?.ToString() == _ct.Me; var once = (bool?)o["once"] == true; var gone = (bool?)o["file_gone"] == true; var at = _ctFiles.GetValueOrDefault(id);
        if (CtPlain(o)) { o["local"] = at?.StartsWith("d:") == true ? File.Exists(at[2..]) ? "saved" : gone ? "away" : "file" : mine ? "filesent" : gone ? "away" : "file"; return o; }
        o["local"] = once ? (mine ? gone ? "seen" : "sent" : at == "x" || gone ? "opened" : "once") : at == "?" ? "odd" : at != null ? CtFile(id) != null ? "here" : "removed" : mine || gone || DateTimeOffset.TryParse(o["sent"]?.ToString(), out var when) && when < DateTimeOffset.Now.AddDays(-30) ? "away" : "coming";
        return o;
    }
    string? CtFile(string id) => _ctFiles.GetValueOrDefault(id) is not { Length: > 2 } at ? null : at[0] == 'g' ? Gallery.Find(at[2..]) : at[0] == 'd' ? null : Path.Combine(at[0] == 'v' ? CtVoices : CtSent, Path.GetFileName(at[2..])) is var f && File.Exists(f) ? f : null;

    /// <summary>What a file really is, from its first bytes. Only pictures and videos pass, whatever the sender called it.</summary>
    static (string Ext, string Type)? CtSniff(byte[] b)
    {
        bool At(int i, string s) => b.Length >= i + s.Length && Encoding.Latin1.GetString(b, i, s.Length) == s;
        if (At(0, "\u0089PNG")) return (".png", "image/png"); if (b.Length > 3 && b[0] == 0xFF && b[1] == 0xD8) return (".jpg", "image/jpeg"); if (At(0, "GIF8")) return (".gif", "image/gif"); if (At(0, "RIFF") && At(8, "WEBP")) return (".webp", "image/webp");
        if (At(4, "ftypqt")) return (".mov", "video/quicktime"); if (At(4, "ftyp") && !At(8, "heic") && !At(8, "mif1") && !At(8, "avif")) return (".mp4", "video/mp4"); if (b.Length > 4 && b[0] == 0x1A && b[1] == 0x45 && b[2] == 0xDF && b[3] == 0xA3) return (Encoding.Latin1.GetString(b, 0, Math.Min(b.Length, 80)).Contains("matroska") ? ".mkv" : ".webm", "video/webm");
        return null;
    }

    /// <summary>Saves someone's file into the gallery, then tells the server. The last person to get it clears it from there.</summary>
    async Task CtReceive(JsonObject m)
    {
        if (m["file"] == null || CtPlain(m) || (bool?)m["once"] == true || m["sender"]?.ToString() == _ct.Me) return; var id = m["id"]!.ToString();
        await _ctTurn.WaitAsync();
        try
        {
            if (!_ctFiles.ContainsKey(id))
            {
                if (await _ct.Download("drops", m["file"]!.ToString()) is not { } data) return;
                if (CtVoice(m)) { if (CtSniff(data)?.Ext == ".webm") { Directory.CreateDirectory(CtVoices); await File.WriteAllBytesAsync(Path.Combine(CtVoices, id + ".webm"), data); CtKeep(id, $"v:{id}.webm"); } else CtKeep(id, "?"); }
                else if (CtSniff(data) is { } kind) { var name = Path.GetFileNameWithoutExtension(m["file_name"]?.ToString() ?? ""); CtKeep(id, "g:" + await Task.Run(() => Gallery.Add(name == "" ? "Chatii" : name, kind.Ext, data))); SendPhotos(); } else CtKeep(id, "?");
                m["file_gone"] = false; CtSend(new { type = "ctMessage", m = CtDress(m) });
            }
            if ((bool?)await _ct.Do("got_file", new() { ["mid"] = id }) == true) await _ct.Remove("drops", new[] { m["file"]!.ToString() });
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { Toast("A picture from Chatii couldn't be saved: " + ex.Message, true); }
        finally { _ctTurn.Release(); }
    }
    /// <summary>Files that arrived while Winii was closed, and any that everyone has but are still on the server.</summary>
    async Task CtCatchUp()
    {
        foreach (var w in await _ct.Get("waiting?select=messages(*)&person=eq." + _ct.Me)) if (w!["messages"] is JsonObject m) await CtReceive((JsonObject)m.DeepClone());
        if (await _ct.Do("old_files") is JsonArray { Count: > 0 } old) await _ct.Remove("drops", old.Select(o => (o as JsonObject)?["old_files"]?.ToString() ?? o!.ToString()));
    }

    static readonly HashSet<string> CtCan = new() { "ask_friend", "answer_friend", "open_dm", "make_group", "add_people", "rename_group", "leave_group", "block_person", "unblock_person", "report_person", "read_room", "set_gif_key", "extras",
        "find_messages", "edit_message", "react", "pin_message", "typing", "mute_room", "set_choices", "set_words", "posts", "like_post", "comments", "add_comment", "delete_comment" };
    static readonly HashSet<string> CtQuiet = new() { "read_room", "extras", "find_messages", "react", "pin_message", "typing", "posts", "like_post", "comments", "add_comment", "delete_comment", "edit_message" }; // these don't change the home page
    async Task CtDo(string op, JsonObject m)
    {
        string S(string k) => m[k]?.ToString() ?? ""; string? Reply() => S("reply") is { Length: > 0 } to ? to : null;
        try
        {
            switch (op)
            {
                case "open": if (_ct.Refresh == null) CtSend(new { type = "chatii", signedIn = false }); else { _ct.Start(); if (_ctHome != null) CtSend(new { type = "chatii", signedIn = true, link = _ct.Connected, home = _ctHome }); await CtSendHome(); } break;
                case "join" or "recover":
                    var code = await _ct.Door(op, S("username"), S("password"), S("code"), S("name")); CtSend(new { type = "ctCode", code }); // shown first: it can't be asked for again
                    await _ct.SignIn(S("username"), S("password")); _ct.Start(); await CtSendHome(); break;
                case "signin": await _ct.SignIn(S("username"), S("password")); _ct.Start(); await CtSendHome(); break;
                case "signout": await _ct.SignOut(); _ctHome = null; CtSend(new { type = "chatii", signedIn = false }); break;
                case "do":
                    var name = S("name"); if (!CtCan.Contains(name)) return; var result = await _ct.Do(name, m["with"]?.DeepClone() as JsonObject);
                    CtSend(new { type = "ctDid", tag = S("tag"), result }); if (!CtQuiet.Contains(name)) await CtSendHome(); break;
                case "at": _ctRoom = S("room"); if (_ctRoom != "" && _store.Notes.RemoveAll(n => n.Kind == "chatii" && n.Target == _ctRoom) > 0) SaveAndSend(); break;
                case "history":
                    string before = S("before"), upto = S("upto"); var pins = (bool?)m["pins"] == true; var list = await _ct.Do("history", new() { ["r"] = S("room"), ["before"] = before == "" ? null : before, ["upto"] = upto == "" ? null : upto, ["pins"] = pins }) as JsonArray ?? new(); var dressed = list.Select(x => CtDress((JsonObject)x!)).ToList(); if (!pins) dressed.Reverse();
                    if (pins) CtSend(new { type = "ctPins", room = S("room"), list = dressed }); else CtSend(new { type = "ctHistory", room = S("room"), before, upto, more = list.Count == 40, list = dressed }); break;
                case "say":
                    var said = await _ct.Do("say", new() { ["mid"] = S("id"), ["r"] = S("room"), ["text_in"] = S("text"), ["drawing_in"] = S("drawing") is { Length: > 0 } d ? d : null, ["fname"] = null, ["ftype"] = null, ["fsize"] = null, ["once_in"] = false, ["reply_to"] = Reply(), ["game_in"] = S("game") is { Length: > 0 } play ? play : null });
                    CtSend(new { type = "ctMessage", m = CtDress((JsonObject)said!) }); break;
                case "pick": await CtPick(S("room"), (bool?)m["once"] == true, (bool?)m["any"] == true, Reply()); break;
                case "gallery": foreach (var pick in m["files"]!.AsArray()) if (Gallery.Find(pick!.ToString()) is { } chosen) await CtSendFile(S("room"), chosen, (bool?)m["once"] == true, Reply()); break;
                case "voice": var sound = Convert.FromBase64String(S("data")); if (CtSniff(sound)?.Ext != ".webm") throw new ChatiiException("That recording didn't work. Try again"); await CtSendBytes(S("room"), $"voice-{Math.Clamp((int?)m["seconds"] ?? 1, 1, 600)}.webm", sound, false, Reply(), true); break;
                case "unsay": var still = (await _ct.Do("delete_message", new() { ["mid"] = S("id") }))?.ToString(); if (!string.IsNullOrEmpty(still)) await _ct.Remove("drops", new[] { still }); break;
                case "save-file": await CtSaveFile(S("id"), S("file"), S("name")); CtSend(new { type = "ctSaved", id = S("id"), room = S("room") }); break;
                case "show-file": if (_ctFiles.GetValueOrDefault(S("id")) is { } spot && spot.StartsWith("d:") && File.Exists(spot[2..])) Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{spot[2..]}\"")); break;
                case "stars": CtSendStars(); break;
                case "star": { var (gif, _) = await CtGif(m); if (CtSniff(gif) is not { Ext: ".gif" or ".webp" } look) throw new ChatiiException("Only GIFs can be starred"); Directory.CreateDirectory(CtStars); var star = Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(gif))[..24].ToLowerInvariant() + look.Ext; File.WriteAllBytes(Path.Combine(CtStars, star), gif); CtSendStars(S("url") is { Length: > 0 } web ? web : S("id"), star); Toast("Starred"); break; }
                case "starred": if (CtFile(S("id")) is { } gifFile && await Task.Run(() => Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(File.ReadAllBytes(gifFile)))[..24].ToLowerInvariant() + Path.GetExtension(gifFile)) is var same && CtStar(same) != null) CtSendStars(S("id"), same); break;
                case "unstar": if (CtStar(S("star")) is { } old) File.Delete(old); CtSendStars(); break;
                case "send-star": if (CtStar(S("star")) is { } mineStar) await CtSendBytes(S("room"), "GIF" + Path.GetExtension(mineStar), await File.ReadAllBytesAsync(mineStar), false, Reply()); break;
                case "keep": if (_ctFiles.GetValueOrDefault(S("id"))?.StartsWith("g:") == true && CtFile(S("id")) != null) { Toast("It's already in your gallery"); break; } var (got, called) = await CtGif(m); if (CtSniff(got) is not { } sort) throw new ChatiiException("That can't go in your gallery"); await Task.Run(() => Gallery.Add(called, sort.Ext, got)); SendPhotos(); Toast("Saved to your gallery"); break;
                case "shot": await Task.Delay(400); if (await Screenshot() is { } shot) await CtSendFile(S("room"), shot, false); break; // the menu has to be gone first
                case "ach-list": if (_games.TryGetValue(S("game"), out var played)) { List<Achievement> earned; try { earned = await ReadAchievements(played); } catch (ArtSiteException ex) { throw new ChatiiException(ex.Message); } CtSend(new { type = "ctAch", game = played.Id, name = played.Name, list = earned.Where(a => a.Earned).OrderByDescending(a => a.When).Take(6).Select(a => a.Name) }); } break;
                case "post-pick": if (PickCt("Choose a picture", CtPictures) is { } wide) { _ctPost = wide; CtSend(new { type = "ctPostPic", url = "/chatii/postpic/" + ++_ctEdits }); } break;
                case "post":
                    string? up = null; if (S("data") is { Length: > 0 } jpeg) { var pic2 = Convert.FromBase64String(jpeg); if (CtSniff(pic2)?.Type != "image/jpeg") throw new ChatiiException("That picture can't be used. Try another"); up = $"{_ct.Me}/{Guid.Parse(S("id")):N}.jpg"; await _ct.Upload("posts", up, pic2, "image/jpeg"); }
                    await _ct.Do("make_post", new() { ["pid"] = S("id"), ["text_in"] = S("text"), ["drawing_in"] = S("drawing") is { Length: > 0 } ink ? ink : null, ["picture_in"] = up }); CtSend(new { type = "ctDid", tag = "posted" }); break;
                case "unpost": var left = (await _ct.Do("delete_post", new() { ["pid"] = S("id") }))?.ToString(); if (!string.IsNullOrEmpty(left)) await _ct.Remove("posts", new[] { left }); CtSend(new { type = "ctDid", tag = "unposted" }); break;
                case "password": // with the recovery code, like Forgot password: every device is signed out, then this one signs back in
                    var mine = _ctHome?["me"]?["username"]?.ToString() ?? throw new ChatiiException("Sign in to Chatii first"); string fresh;
                    try { fresh = await _ct.Door("recover", mine, S("password"), S("code"), ""); } catch (ChatiiException ex) when (ex.Message.Contains("recovery code")) { throw new ChatiiException("That recovery code isn't right"); }
                    CtSend(new { type = "ctCode", code = fresh, reset = true }); await _ct.SignIn(mine, S("password")); _ct.Start(); await CtSendHome(); break;
                case "others": await _ct.SignOutOthers(); CtSend(new { type = "ctDid", tag = "others" }); break;
                case "forget": await CtForgetMe(S("password")); break;
                case "gifs": await CtGifs(S("find")); break;
                case "gif":
                    if (!CtGifUrl(S("url"), out var u)) return; using (var web = new System.Net.Http.HttpClient()) await CtSendBytes(S("room"), "GIF", await web.GetByteArrayAsync(u), false, Reply()); break;
                case "look":
                    var id = S("id"); if (await _ct.Download("drops", S("file")) is not { } pic || CtSniff(pic) is null) { CtKeep(id, "x"); CtSend(new { type = "ctOnce", id, gone = true }); break; }
                    _ctOnce[id] = pic; CtKeep(id, "x"); CtSend(new { type = "ctOnce", id }); // opened now, so it can't be opened again even if Winii closes
                    if ((bool?)await _ct.Do("got_file", new() { ["mid"] = id }) == true) await _ct.Remove("drops", new[] { S("file") }); break;
                case "looked": _ctOnce.Clear(); break;
                case "profile": await CtProfile(S("name"), null, null); break;
                case "face": await CtFace(S("kind"), m); break;
                case "signal": var words = new JsonObject { ["p"] = S("to"), ["r"] = S("room"), ["payload"] = m["data"]!.DeepClone() }; await _ctSignals.WaitAsync(); try { await _ct.Do("signal", words); } finally { _ctSignals.Release(); } break; // one at a time, so they arrive in order
                case "menu-ask": { var gid = S("game"); if (_menu == null && _on.TryGetValue(gid, out var running)) { var w = _ctOver1.Game == gid ? _ctOver1.Window : IntPtr.Zero; try { if (w == IntPtr.Zero && running.Own is { } own) { own.Refresh(); w = own.MainWindowHandle; } } catch (InvalidOperationException) { } if (w == IntPtr.Zero) break; var ask = new GameMenu(w, S("title"), S("note"), false, m["items"]!.AsArray().Select(x => (x!["name"]!.ToString(), x["id"]!.ToString())).ToList(), true); _menu = ask; ask.Closed += (_, _) => { if (_menu == ask) _menu = null; }; ask.Picked += what => { if (what.StartsWith("ct:")) CtSend(new { type = "ctPick", id = what[3..], game = gid }); }; ask.Open(); } } break;
                case "say-over": CtNote("Chatii", S("text"), "friends"); break;
                case "menu": _ctMenu = (JsonArray)m["items"]!.DeepClone(); break;
                case "over": CtOver((bool?)m["on"] == true, (int?)m["w"] ?? 0, (int?)m["h"] ?? 0); break;
                case "copy": try { Clipboard.SetText(S("text")); Toast("Copied"); } catch (COMException) { Toast("Windows couldn't copy that. Try again", true); } break;
                case "copypic":
                    try { var still2 = CtFile(S("id")); if (S("data") is { Length: > 0 } ink2) { Directory.CreateDirectory(CtDir); still2 = Path.Combine(CtDir, "copy.png"); File.WriteAllBytes(still2, Convert.FromBase64String(ink2)); } if (still2 == null) throw new ChatiiException("That isn't on this computer anymore"); Gallery.Copy(still2); Toast("Copied"); }
                    catch (COMException) { Toast("Windows couldn't copy that. Try again", true); } break;
                case "missed": CtNote(S("name"), "Missed call on Chatii", S("room")); break;
                default: await PartyDo(op, m); break;
            }
        }
        catch (Exception ex) when (ex is ChatiiException or System.Net.Http.HttpRequestException or IOException or UnauthorizedAccessException) { CtSend(new { type = "ctFailed", op, id = S("id"), tag = S("tag"), text = ex.Message }); }
    }

    // ---------- sending pictures and videos ----------
    static readonly string CtPictures = "Pictures|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp";
    string? PickCt(string title, string filter)
    {
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_CHATII_PICK") is { } test) return test;
#endif
        var d = new OpenFileDialog { Title = title, Filter = filter }; return d.ShowDialog(this) == true ? d.FileName : null;
    }
    async Task CtPick(string room, bool once, bool any, string? reply)
    {
        string[] files;
#if DEBUG
        if (Environment.GetEnvironmentVariable("WINII_CHATII_PICK") is { } test) files = any ? File.ReadAllLines(test + ".list") : new[] { test }; else
#endif
        {
            var d = new OpenFileDialog { Title = any ? "Choose files to send" : once ? "Choose a picture to be seen once" : "Choose pictures or videos", Filter = any ? "All files|*.*" : once ? "Pictures|*.png;*.jpg;*.jpeg;*.gif;*.webp" : "Pictures and videos|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.mp4;*.webm;*.mov", Multiselect = !once }; if (d.ShowDialog(this) != true) return; files = d.FileNames;
        }
        foreach (var f in files) await CtSendFile(room, f, once, reply);
    }
    async Task CtSendFile(string room, string file, bool once, string? reply = null)
    {
        if (new FileInfo(file).Length > Chatii.MaxFile) throw new ChatiiException($"{Path.GetFileName(file)} is over 50 MB, the most Chatii can send");
        await CtSendBytes(room, Path.GetFileName(file), await File.ReadAllBytesAsync(file), once, reply);
    }
    // Chatii isn't for passing games around, on their own or inside a zip
    static readonly Regex CtRoms = new(@"\.(nes|fds|unf|sfc|smc|n64|z64|v64|gb|gbc|gba|nds|dsi|3ds|cia|cci|gcm|gcz|rvz|wbfs|wad|wia|wua|wux|nsp|xci|nsz|xcz|sms|gg|32x|pce|ngp|ngc|vb|lnx|a26|a78|iso|cso|chd|pbp|cdi|gdi)$", RegexOptions.IgnoreCase);
    static bool CtIsRom(string name, byte[] data)
    {
        if (CtRoms.IsMatch(name)) return true; if (data.Length < 4 || data[0] != 'P' || data[1] != 'K') return false;
        try { using var z = new ZipArchive(new MemoryStream(data)); return z.Entries.Any(e => CtRoms.IsMatch(e.FullName)); } catch (InvalidDataException) { return false; }
    }
    async Task CtSendBytes(string room, string name, byte[] data, bool once, string? reply = null, bool voice = false)
    {
        if (data.LongLength > Chatii.MaxFile) throw new ChatiiException("That file is too big"); if (data.Length == 0) throw new ChatiiException($"{name} is empty"); if (await Task.Run(() => CtIsRom(name, data))) throw new ChatiiException($"{name} looks like a game, and Chatii can't send those");
        var kind = CtSniff(data); if (once && kind?.Type.StartsWith("image/") != true) throw new ChatiiException($"{name} isn't a picture Chatii can send"); var type = voice ? "audio/webm" : kind?.Type ?? "application/octet-stream";
        var id = Guid.NewGuid().ToString(); var path = $"{Guid.Parse(room)}/{id}"; CtSend(new { type = "ctSending", id, room, name = voice ? "voice message" : name });
        try
        {
            await _ct.Upload("drops", path, data, type);
            if (!once && kind is { } k) { var to = voice ? CtVoices : CtSent; Directory.CreateDirectory(to); await File.WriteAllBytesAsync(Path.Combine(to, id + k.Ext), data); CtKeep(id, (voice ? "v:" : "s:") + id + k.Ext); } // so I can still see what I sent once it's off the server
            JsonNode? m; try { m = await _ct.Do("say", new() { ["mid"] = id, ["r"] = room, ["text_in"] = "", ["drawing_in"] = null, ["fname"] = name.Length > 200 ? name[..150] + name[^50..] : name, ["ftype"] = type, ["fsize"] = data.LongLength, ["once_in"] = once, ["reply_to"] = reply }); }
            catch (ChatiiException) { try { await _ct.Remove("drops", new[] { path }); } catch (ChatiiException) { } throw; }
            CtSend(new { type = "ctMessage", m = CtDress((JsonObject)m!) });
        }
        catch (ChatiiException) { CtSend(new { type = "ctUnsent", id }); throw; }
    }

    [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath(in Guid which, uint how, IntPtr who, [MarshalAs(UnmanagedType.LPWStr)] out string path);
    static string CtDownloads =>
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_DOWNLOADS") ??
#endif
        (SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"), 0, IntPtr.Zero, out var p) == 0 ? p : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"));
    /// <summary>Saves a file someone sent into Downloads. It's marked as coming from the internet, so Windows checks it before it's opened. Winii never opens it.</summary>
    async Task CtSaveFile(string id, string file, string name)
    {
        await _ctTurn.WaitAsync();
        try
        {
            if (await _ct.Download("drops", file) is not { } data) throw new ChatiiException("That file isn't on Chatii anymore");
            name = string.Concat(Path.GetFileName(name.Replace('/', '\\')).Where(c => c >= 32 && c is not (>= '\u202A' and <= '\u202E' or >= '\u2066' and <= '\u2069') && !Path.GetInvalidFileNameChars().Contains(c))).Trim(' ', '.'); if (name == "" || Regex.IsMatch(name, @"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", RegexOptions.IgnoreCase)) name = "File " + name; // hidden characters could make a program look like a picture
            string stem = Path.GetFileNameWithoutExtension(name), ext = Path.GetExtension(name); if (stem.Length > 120) stem = stem[..120]; var dir = CtDownloads; Directory.CreateDirectory(dir); var to = Path.Combine(dir, stem + ext); for (var i = 2; File.Exists(to); i++) to = Path.Combine(dir, $"{stem} ({i}){ext}");
            await File.WriteAllBytesAsync(to + ".part", data); File.Move(to + ".part", to); try { File.WriteAllText(to + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n"); } catch (Exception ex) when (ex is IOException or NotSupportedException or ArgumentException) { } // drives that can't hold the mark
            CtKeep(id, "d:" + to); Toast($"Saved {Path.GetFileName(to)} to Downloads"); if ((bool?)await _ct.Do("got_file", new() { ["mid"] = id }) == true) await _ct.Remove("drops", new[] { file });
        }
        finally { _ctTurn.Release(); }
    }

    // ---------- GIFs kept for later ----------
    static string? CtStar(string name) => Regex.IsMatch(name, @"^[0-9a-f]{24}\.(gif|webp)$") && Path.Combine(CtStars, name) is var f && File.Exists(f) ? f : null;
    void CtSendStars(string? from = null, string? star = null) => CtSend(new { type = "ctStars", from, star, list = Directory.Exists(CtStars) ? new DirectoryInfo(CtStars).GetFiles().OrderByDescending(f => f.LastWriteTimeUtc).Select(f => f.Name) : Enumerable.Empty<string>() });
    static bool CtGifUrl(string url, out Uri? u) => Uri.TryCreate(url, UriKind.Absolute, out u) && (u.Scheme == "https" && u.Host.EndsWith(".giphy.com") || CtGifSite != GifSite);
    /// <summary>The bytes of a picture in a chat, a starred GIF, or one from the search.</summary>
    async Task<(byte[] Data, string Name)> CtGif(JsonObject m)
    {
        if (m["star"]?.ToString() is { } star && CtStar(star) is { } kept) return (await File.ReadAllBytesAsync(kept), "GIF"); if (m["id"]?.ToString() is { } id && CtFile(id) is { } f) return (await File.ReadAllBytesAsync(f), _ctFiles[id][0] == 'g' ? Path.GetFileNameWithoutExtension(f) : "Chatii");
        if (!CtGifUrl(m["url"]?.ToString() ?? "", out var u)) throw new ChatiiException("That isn't on this computer anymore"); using var web = new System.Net.Http.HttpClient(); return (await web.GetByteArrayAsync(u), "GIF");
    }

    /// <summary>GIPHY's smaller copies leave pictures out, which looks choppy, so the biggest one that's still quick to send is used.</summary>
    static string? CtWhole(JsonNode? all) => new[] { "original", "downsized_large", "downsized_medium", "downsized" }.Select(k => all?[k]).Where(x => x?["url"] != null).FirstOrDefault(x => !long.TryParse(x!["size"]?.ToString(), out var size) || size is > 0 and <= 12_000_000)?["url"]?.ToString() ?? all?["downsized"]?["url"]?.ToString();
    const string GifSite = "https://api.giphy.com";
    static readonly string CtGifSite =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_GIFS") ??
#endif
        GifSite;
    async Task CtGifs(string find)
    {
        var key = (await _ct.Do("extras"))?["gifs"]?.ToString(); if (string.IsNullOrEmpty(key)) throw new ChatiiException("GIF search isn't set up yet");
        using var web = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromSeconds(15) }; string text;
        try { text = await web.GetStringAsync($"{CtGifSite}/v1/gifs/{(find == "" ? "trending" : "search")}?api_key={Uri.EscapeDataString(key)}&limit=24&rating=pg-13" + (find == "" ? "" : "&q=" + Uri.EscapeDataString(find))); }
        catch (Exception ex) when (ex is System.Net.Http.HttpRequestException or TaskCanceledException) { throw new ChatiiException("GIF search didn't answer. Try again soon"); }
        CtSend(new { type = "ctGifs", find, list = (JsonNode.Parse(text)?["data"] as JsonArray ?? new()).Select(g => new { name = g!["title"]?.ToString(), small = g["images"]?["fixed_width"]?["url"]?.ToString(), full = CtWhole(g["images"]) }).Where(g => g.small != null && g.full != null) });
    }

    // ---------- my profile ----------
    async Task CtProfile(string? name, string? picture, string? banner, bool clearPicture = false, bool clearBanner = false)
    {
        var me = _ctHome?["me"] as JsonObject ?? throw new ChatiiException("Sign in to Chatii first"); string? old = me["picture"]?.ToString(), wide = me["banner"]?.ToString(); name = (name ?? me["name"]!.ToString()).Trim(); if (name == "") throw new ChatiiException("Type a name first");
        await _ct.Do("edit_profile", new() { ["new_name"] = name.Length > 30 ? name[..30] : name, ["new_picture"] = clearPicture ? null : picture ?? old, ["new_banner"] = clearBanner ? null : banner ?? wide });
        var gone = new[] { picture != null || clearPicture ? old : null, banner != null || clearBanner ? wide : null }.OfType<string>().ToList(); foreach (var g in gone) CtForget(Path.GetFileNameWithoutExtension(g));
        await _ct.Remove("faces", gone); await CtSendHome();
    }
    string? _ctEdit, _ctPost; int _ctEdits; // the picture open in the editor, and the one going in a post
    /// <summary>Choosing, editing, saving or removing the profile picture or banner. The interface does the cropping, and what it saves has no hidden details like where it was taken.</summary>
    async Task CtFace(string kind, JsonObject m)
    {
        bool banner = kind == "banner", group = kind == "group"; var room = m["room"]?.ToString() ?? "";
        var now = (group ? (_ctHome?["rooms"] as JsonArray)?.FirstOrDefault(r => r!["id"]!.ToString() == room) : _ctHome?["me"])?[group ? "picture" : kind]?.ToString() ?? "";
        async Task Group(string? path) { await _ct.Do("set_group_picture", new() { ["r"] = room, ["path"] = path }); if (now != "") { CtForget(Path.GetFileNameWithoutExtension(now)); await _ct.Remove("faces", new[] { now }); } await CtSendHome(); }
        if ((bool?)m["clear"] == true) { if (group) await Group(null); else await CtProfile(null, null, null, !banner, banner); return; }
        if (m["data"]?.ToString() is { } text)
        {
            var data = new byte[text.Length]; if (!Convert.TryFromBase64String(text, data, out var n) ) throw new ChatiiException("That picture can't be used. Try another");
            data = data[..n]; var type = CtSniff(data)?.Type; if (type != "image/jpeg" && (type != "image/webp" || CtFirstFrame(data) == null)) throw new ChatiiException("That picture can't be used. Try another");
            var name = Guid.NewGuid().ToString("N"); var plain = (bool?)m["plain"] == true;
            // the original stays on this PC, so editing again can zoom back out
            try { Directory.CreateDirectory(CtMine); if (!plain && _ctEdit != null) File.Copy(_ctEdit, Path.Combine(CtMine, name + Path.GetExtension(_ctEdit))); if (plain || _ctEdit != null) File.WriteAllText(Path.Combine(CtMine, name + ".json"), m["crop"]?.ToJsonString() ?? "{}"); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { CtForget(name); }
            var path = $"{(group ? Guid.Parse(room).ToString() : _ct.Me)}/{name}.jpg"; try { await _ct.Upload("faces", path, data, type); if (group) await Group(path); else await CtProfile(null, banner ? null : path, banner ? path : null); } catch { CtForget(name); throw; }
            CtSend(new { type = "ctDid", tag = "face" }); return;
        }
        if ((bool?)m["edit"] == true)
        {
            if (now == "") return; var name = Path.GetFileNameWithoutExtension(now); JsonNode? crop = null; _ctEdit = null;
            try { if (Directory.Exists(CtMine)) _ctEdit = Directory.GetFiles(CtMine, name + ".*").FirstOrDefault(f => !f.EndsWith(".json")); if (File.Exists(Path.Combine(CtMine, name + ".json"))) crop = JsonNode.Parse(File.ReadAllText(Path.Combine(CtMine, name + ".json"))); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Text.Json.JsonException) { crop = null; }
            CtSend(new { type = "ctEdit", kind, room, crop, url = _ctEdit == null ? "/chatii/live/" + now : "/chatii/edit/" + ++_ctEdits }); return;
        }
        if ((m["file"]?.ToString() is { } shot ? Gallery.Find(shot) : PickCt(banner ? "Choose a banner" : group ? "Choose a group picture" : "Choose a profile picture", CtPictures)) is not { } chosen) return; _ctEdit = chosen;
        CtSend(new { type = "ctEdit", kind, room, url = "/chatii/edit/" + ++_ctEdits });
    }
    /// <summary>Deletes the account. The server wants the password typed just before, so an unlocked PC isn't enough.</summary>
    async Task CtForgetMe(string password)
    {
        var me = _ctHome?["me"] as JsonObject ?? throw new ChatiiException("Sign in to Chatii first"); var mine = new List<string>(); await _ct.SignIn(me["username"]!.ToString(), password);
        for (string? before = null; ;) { var some = await _ct.Do("posts", new() { ["p"] = _ct.Me, ["before"] = before }) as JsonArray ?? new(); mine.AddRange(some.Select(p => p!["picture"]?.ToString()).OfType<string>()); if (some.Count < 20) break; before = some[^1]!["made"]!.ToString(); }
        await _ct.Do("forget_me");
        try { await _ct.Remove("posts", mine); await _ct.Remove("faces", new[] { me["picture"]?.ToString(), me["banner"]?.ToString() }.OfType<string>()); } catch (ChatiiException ex) { Debug.WriteLine(ex); }
        await _ct.SignOut(); _ctHome = null; CtSend(new { type = "chatii", signedIn = false }); Toast("Your Chatii account was deleted");
    }
    static readonly string CtMine = Path.Combine(CtDir, "mine");
    static void CtForget(string name) { try { if (Directory.Exists(CtMine)) foreach (var f in Directory.GetFiles(CtMine, name + ".*")) File.Delete(f); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } }

    /// <summary>Chatii's pictures and videos for the interface: /chatii/file, /chatii/small, /chatii/once, /chatii/face, /chatii/post and /chatii/star.</summary>
    bool CtServe(CoreWebView2WebResourceRequestedEventArgs e, string[] parts)
    {
        if (parts.Length < 3) return false; var id = Uri.UnescapeDataString(parts[2]);
        if (parts[1] == "once") { if (!_ctOnce.TryGetValue(id, out var b) || CtSniff(b) is not { } k) return false; e.Response = _env!.CreateWebResourceResponse(new MemoryStream(b), 200, "OK", $"Content-Type: {k.Type}\nCache-Control: no-store"); return true; }
        if (parts[1] == "small" && CtFile(id) is { } small) { _ = SendThumb(e, small); return true; }
        if (parts[1] == "edit" && _ctEdit != null && File.Exists(_ctEdit)) { ServeFile(e, _ctEdit); return true; }
        if (parts[1] == "postpic" && _ctPost != null && File.Exists(_ctPost)) { ServeFile(e, _ctPost); return true; }
        if (parts[1] == "star" && CtStar(id) is { } star) { ServeFile(e, star); return true; }
        if (parts[1] == "file" && CtFile(id) is { } file) { ServeFile(e, file); return true; }
        if (parts[1] is "face" or "live" or "post" && parts.Length == 4 && Guid.TryParse(id, out _) && Regex.IsMatch(parts[3], @"^[0-9a-f]{32}\.jpg$")) { _ = CtSendFace(e, parts[1] == "post" ? "posts" : "faces", id, parts[3], parts[1] == "live"); return true; }
        return false;
    }
    /// <summary>The first frame of a moving WebP as a picture of its own, or null when it doesn't move. These come from other people, so nothing in the file is trusted.</summary>
    static byte[]? CtFirstFrame(byte[] b)
    {
        static (int At, int Size)? Find(byte[] b, int from, int to, Func<string, bool> want)
        {
            while (from + 8 <= to) { var size = BitConverter.ToUInt32(b, from + 4); if (size > to - from - 8) return null; if (want(Encoding.Latin1.GetString(b, from, 4))) return (from, (int)size); from += 8 + (int)(size + (size & 1)); }
            return null;
        }
        if (CtSniff(b)?.Ext != ".webp" || Find(b, 12, b.Length, k => k == "ANMF") is not { Size: > 24 } f || Find(b, f.At + 24, f.At + 8 + f.Size, k => k is "VP8 " or "VP8L") is not { } pic) return null;
        var part = b.AsSpan(pic.At, 8 + pic.Size); var odd = pic.Size & 1; var o = new MemoryStream(); o.Write("RIFF"u8); o.Write(BitConverter.GetBytes(4 + part.Length + odd)); o.Write("WEBP"u8); o.Write(part); if (odd == 1) o.WriteByte(0); return o.ToArray();
    }
    /// <summary>A profile, banner, group or post picture. Moving ones are kept still: only "live" gives the moving one, for while it's hovered over.</summary>
    async Task CtSendFace(CoreWebView2WebResourceRequestedEventArgs e, string bucket, string who, string name, bool live)
    {
        using var wait = e.GetDeferral(); var dir = Path.Combine(CtDir, bucket); var kept = Path.Combine(dir, name); byte[]? b = null;
        try { if (File.Exists(kept)) b = await File.ReadAllBytesAsync(kept); else if ((b = await _ct.Download(bucket, $"{who}/{name}")) != null) { Directory.CreateDirectory(dir); await File.WriteAllBytesAsync(kept, b); } } catch (Exception ex) when (ex is ChatiiException or IOException or UnauthorizedAccessException) { }
        var still = b == null ? null : CtFirstFrame(b); if (!live) b = still ?? b;
        e.Response = b == null ? _env!.CreateWebResourceResponse(null, 404, "Not found", "") : _env!.CreateWebResourceResponse(new MemoryStream(b), 200, "OK", $"Content-Type: {CtSniff(b)?.Type ?? "image/jpeg"}\nCache-Control: max-age=86400"); wait.Complete();
    }
    /// <summary>A picture or video, a piece at a time when the player asks for that, so long videos can be skipped through.</summary>
    void ServeFile(CoreWebView2WebResourceRequestedEventArgs e, string file)
    {
        var type = Path.GetExtension(file).ToLowerInvariant() switch { ".png" => "image/png", ".jpg" or ".jpeg" => "image/jpeg", ".gif" => "image/gif", ".webp" => "image/webp", ".bmp" => "image/bmp", ".mp4" => "video/mp4", ".webm" => "video/webm", ".mov" => "video/mp4", _ => "application/octet-stream" };
        using var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); long all = f.Length, from = 0, to = all - 1; var part = false;
        if (e.Request.Headers.Contains("Range") && Regex.Match(e.Request.Headers.GetHeader("Range"), @"^bytes=(\d+)-(\d*)$") is { Success: true } r && long.TryParse(r.Groups[1].Value, out from) && from < all) { part = true; to = Math.Min(all - 1, Math.Min(from + 4_000_000, long.TryParse(r.Groups[2].Value, out var last) ? last : all - 1)); } else from = 0;
        var b = new byte[Math.Max(0, to - from + 1)]; f.Position = from; f.ReadExactly(b);
        e.Response = _env!.CreateWebResourceResponse(new MemoryStream(b), part ? 206 : 200, part ? "Partial Content" : "OK", $"Content-Type: {type}\nAccept-Ranges: bytes\nCache-Control: no-cache" + (part ? $"\nContent-Range: bytes {from}-{to}/{all}" : ""));
    }
    /// <summary>A gallery picture got a new name, so chats that show it follow along.</summary>
    void CtRenamed(string from, string to) { foreach (var id in _ctFiles.Where(x => x.Value == "g:" + from).Select(x => x.Key).ToList()) CtKeep(id, "g:" + to); }

    // ---------- the overlay: who's in the call, over whatever is in front ----------
    CtOverlay? _ctOver;
    async Task CtNewWindow(CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true; if (e.Uri != Origin + "over.html" || _ctOver != null) return;
        using var wait = e.GetDeferral(); var o = _ctOver = new CtOverlay(); o.Prepare(); await o.Web.EnsureCoreWebView2Async(_env); var core = o.Web.CoreWebView2; core.Settings.AreDefaultContextMenusEnabled = false;
        core.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All); core.WebResourceRequested += Serve; core.NavigationStarting += (_, x) => x.Cancel = !x.Uri.StartsWith(Origin); core.NewWindowRequested += (_, x) => x.Handled = true;
        core.WindowCloseRequested += (_, _) => { o.Close(); if (_ctOver == o) _ctOver = null; }; e.NewWindow = core; wait.Complete();
    }
    int _ctOverTall;
    void CtOver(bool on, int w, int h) { _ctOverTall = on && _ctOver != null ? h + 18 : 0; if (_ctOver == null) return; if (on) _ctOver.Place(w, h); else _ctOver.Away(); }

    /// <summary>What the menu over a game offers for Chatii. The page keeps the list, since it runs the calls.</summary>
    List<(string, string)> CtMenu(Game g)
    {
        var all = _ctMenu.Select(x => (x!["name"]!.ToString(), x["id"]!.ToString())).Take(8).ToList(); if (_ct.Refresh != null && CoreOf(g) != null) all.Insert(all.FindIndex(x => x.Item2 is "calls" or "hang") + 1, (_partyGame == g.Id ? "Invite friends to play" : "Open to multiplayer", "play")); return all;
    }

    // ---------- playing together: RetroArch's own multiplayer, carried over the players' direct connection ----------
    // These are the systems RetroArch's guide says it suits. Newer consoles are too much work to keep in step, and handhelds need a link cable
    static readonly Regex PartyCores = new(@"(fceumm|nestopia|quicknes|mesen|snes9x\w*|bsnes\w*|genesis_plus_gx\w*|picodrive|blastem|smsplus|gearsystem|fbneo|fbalpha\w*|mame2003\w*|stella\w*|prosystem|mednafen_pce\w*|bluemsx|fmsx|geolith|neocd|sameboy|tgbdual)_libretro", RegexOptions.IgnoreCase);
    static string? CoreOf(Game g) => g.Rom != null && g.Installed && Path.GetFileName(g.Target).Equals("retroarch.exe", StringComparison.OrdinalIgnoreCase) && PartyCores.Match(g.ArgTemplate ?? "") is { Success: true } m ? m.Groups[1].Value.ToLowerInvariant() : null;
    sealed class Pipe { public required TcpClient Tcp; public readonly Channel<byte[]> Out = Channel.CreateUnbounded<byte[]>(); }
    readonly Dictionary<string, Pipe> _pipes = new(); TcpListener? _partyDoor; int _partyPort; string? _partyGame;

    async Task PartyDo(string op, JsonObject m)
    {
        string S(string k) => m[k]?.ToString() ?? "";
        switch (op)
        {
            case "party-games": CtSend(new { type = "ctParty", what = "games", list = _games.Values.Where(g => CoreOf(g) != null).Select(g => g.Id) }); break;
            case "party-host":
                if (!_games.TryGetValue(S("game"), out var g) || CoreOf(g) is not { } core) throw new ChatiiException("That game can't be played together yet");
                PartyEnd(); if (_on.ContainsKey(g.Id)) await PartyClose(g); var sum = await Task.Run(() => Sum(g.Rom!)); _partyPort = FreePort(); _partyGame = g.Id;
                Launch(g.Id, "--host", "--port=" + _partyPort, "--nick=" + Nick(), "--appendconfig=" + PartyFile()); if (!_on.ContainsKey(g.Id)) throw new ChatiiException($"{g.Name} didn't start");
                for (var i = 0; ; i++) { if (IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(l => l.Port == _partyPort)) break; if (_partyGame != g.Id || !_on.ContainsKey(g.Id) || i > 240) { PartyEnd(); throw new ChatiiException($"{g.Name} didn't open for friends"); } await Task.Delay(250); }
                CtSend(new { type = "ctParty", what = "up", game = g.Id, name = g.Name, core, sum, system = g.Source }); break;
            case "party-find": var mine = await PartyFind(S("sum"), S("core"), S("game")); CtSend(new { type = "ctParty", what = "have", tag = S("tag"), game = mine?.Id }); break;
            case "party-join":
                if (!_games.TryGetValue(S("game"), out var j) || CoreOf(j) == null) throw new ChatiiException("You don't have that game"); PartyEnd(); if (_on.ContainsKey(j.Id)) await PartyClose(j);
                var door = _partyDoor = new TcpListener(IPAddress.Loopback, 0); door.Start(); _partyGame = j.Id; _ = PartyWait(door); Launch(j.Id, "--connect=127.0.0.1", "--port=" + ((IPEndPoint)door.LocalEndpoint).Port, "--nick=" + Nick(), "--appendconfig=" + PartyFile()); if (_on.ContainsKey(j.Id)) CtSend(new { type = "ctParty", what = "joined", game = j.Id }); else { PartyEnd(); throw new ChatiiException($"{j.Name} didn't start"); } break;
            case "party-end": PartyEnd(); break;
            case "pipe":
                var peer = S("peer"); if (S("what") == "open") { Drop(peer); var p = _pipes[peer] = new Pipe { Tcp = new TcpClient { NoDelay = true } }; _ = Carry(peer, p, _partyPort); }
                else if (S("what") == "close") Drop(peer); else if (_pipes.TryGetValue(peer, out var to)) to.Out.Writer.TryWrite(Convert.FromBase64String(S("data"))); break;
        }
    }
    string Nick() => Regex.Replace(_ctHome?["me"]?["username"]?.ToString() ?? "player", @"[^\w]", "");
    static int FreePort() { var l = new TcpListener(IPAddress.Loopback, 0); l.Start(); var p = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return p; }
    /// <summary>Keeps the game off RetroArch's public list, and leaves the router alone.</summary>
    static string PartyFile() { Directory.CreateDirectory(CtDir); var f = Path.Combine(CtDir, "party.cfg"); File.WriteAllText(f, "netplay_public_announce = \"false\"\nnetplay_nat_traversal = \"false\"\nnetplay_use_mitm_server = \"false\"\nnetplay_start_as_spectator = \"false\"\npause_nonactive = \"false\"\nconfig_save_on_exit = \"false\"\n"); return f; }
    async Task PartyClose(Game g)
    {
        var own = _on.TryGetValue(g.Id, out var x) ? x.Own : null; try { own?.CloseMainWindow(); } catch (InvalidOperationException) { }
        for (var i = 0; i < 40 && _on.ContainsKey(g.Id); i++) await Task.Delay(250); if (_on.ContainsKey(g.Id)) throw new ChatiiException($"Close {g.Name} first, then try again");
    }
    void PartyEnd() { _partyDoor?.Stop(); _partyDoor = null; _partyGame = null; foreach (var k in _pipes.Keys.ToList()) Drop(k); }
    void Drop(string peer) { if (!_pipes.Remove(peer, out var p)) return; p.Out.Writer.TryComplete(); p.Tcp.Dispose(); }
    async Task PartyWait(TcpListener door)
    {
        try { while (true) { var c = await door.AcceptTcpClientAsync(); c.NoDelay = true; Drop("host"); var p = _pipes["host"] = new Pipe { Tcp = c }; CtSend(new { type = "ctPipe", peer = "host", what = "open" }); _ = Carry("host", p, 0); } }
        catch (Exception ex) when (ex is SocketException or ObjectDisposedException or InvalidOperationException) { }
    }
    async Task Carry(string peer, Pipe p, int port)
    {
        try
        {
            if (port != 0) await p.Tcp.ConnectAsync(IPAddress.Loopback, port); var s = p.Tcp.GetStream();
            var write = Task.Run(async () => { try { await foreach (var b in p.Out.Reader.ReadAllAsync()) await s.WriteAsync(b); } catch (Exception ex) when (ex is IOException or ObjectDisposedException) { } });
            var part = new byte[16000]; int n; while ((n = await s.ReadAsync(part)) > 0) CtSend(new { type = "ctPipe", peer, what = "data", data = Convert.ToBase64String(part, 0, n) });
        }
        catch (Exception ex) when (ex is IOException or SocketException or ObjectDisposedException or InvalidOperationException) { }
        if (_pipes.TryGetValue(peer, out var now) && now == p) { Drop(peer); CtSend(new { type = "ctPipe", peer, what = "close" }); }
    }

    /// <summary>The same game on this computer: the exact same contents, whatever the file is called.</summary>
    async Task<Game?> PartyFind(string sum, string core, string id)
    {
        var all = _games.Values.Where(g => CoreOf(g) == core).OrderBy(g => g.Id != id).Select(g => (g, g.Rom!)).ToList();
        return await Task.Run(() => all.FirstOrDefault(x => { try { return Sum(x.Item2) == sum; } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException) { return false; } }).g);
    }
    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> Sums = new(); static readonly uint[] CrcTable = Enumerable.Range(0, 256).Select(i => { var c = (uint)i; for (var k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320 ^ c >> 1 : c >> 1; return c; }).ToArray();
    static string Sum(string file) => Sums.GetOrAdd(file + File.GetLastWriteTimeUtc(file).Ticks, _ =>
    {
        if (file.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)) { using var z = ZipFile.OpenRead(file); return string.Join("-", z.Entries.Where(e => e.Length > 0).Select(e => e.Crc32.ToString("x8")).OrderBy(x => x)); } // a zip already knows
        using var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite); var b = new byte[1 << 16]; var c = 0xFFFFFFFF; int n; while ((n = f.Read(b)) > 0) for (var i = 0; i < n; i++) c = CrcTable[(c ^ b[i]) & 0xFF] ^ c >> 8; return (~c).ToString("x8");
    });
}

/// <summary>The small window over a game that shows the call. Clicks go through it, and it never takes the front.</summary>
public sealed class CtOverlay : Window
{
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern nint Style(IntPtr h, int which);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] static extern nint SetStyle(IntPtr h, int which, nint to);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte see, uint how);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint how);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint how);
    [DllImport("user32.dll")] static extern bool GetMonitorInfoW(IntPtr m, ref Info i);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int what, ref int v, int size);
    [StructLayout(LayoutKind.Sequential)] struct Info { public int Size, L, T, R, B, WL, WT, WR, WB; public uint Flags; }
    public readonly Microsoft.Web.WebView2.Wpf.WebView2 Web = new() { DefaultBackgroundColor = System.Drawing.Color.FromArgb(27, 51, 82) }; IntPtr _me;

    public CtOverlay() { Title = "Chatii Overlay"; WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize; ShowInTaskbar = false; ShowActivated = false; Topmost = true; Focusable = false; WindowStartupLocation = WindowStartupLocation.Manual; Left = Top = -4000; Width = 300; Height = 80; Content = Web; }
    /// <summary>Keeps a window from ever taking the front.</summary>
    public static void Still(IntPtr h) => SetStyle(h, -20, Style(h, -20) | 0x08000000);
    public void Prepare()
    {
        _me = new System.Windows.Interop.WindowInteropHelper(this).EnsureHandle(); SetStyle(_me, -20, Style(_me, -20) | 0x08000000 | 0x80000 | 0x20 | 0x80); SetLayeredWindowAttributes(_me, 0, 235, 2); // never active, clicks pass through, not in Alt+Tab
        var round = 2; DwmSetWindowAttribute(_me, 33, ref round, 4); Show(); Away();
    }
    /// <summary>In the top right corner of the display being used. w and t are in thousandths of its height, so it's the same size everywhere.</summary>
    public void Place(int w, int t)
    {
        if (MainWindow.Aside) { SetWindowPos(_me, -1, -9000, 0, w, t, 0x10); return; }
        var i = new Info { Size = Marshal.SizeOf<Info>() }; GetMonitorInfoW(MonitorFromWindow(GetForegroundWindow(), 2), ref i); var s = (i.B - i.T) / 1000.0; int x = (int)(w * s), y = (int)(t * s), gap = (int)(18 * s); SetWindowPos(_me, -1, i.R - x - gap, i.T + gap, x, y, 0x10);
    }
    public void Away() => SetWindowPos(_me, -1, -4000, -4000, 0, 0, 0x11);
}
