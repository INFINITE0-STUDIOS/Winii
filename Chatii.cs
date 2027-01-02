using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;

namespace Winii;

public class ChatiiException(string message) : Exception(message);

/// <summary>Talks to Chatii's server, a Supabase project. What each account may see or do is decided there (chatii/setup.sql), never here.</summary>
public sealed class Chatii : IDisposable
{
    // Both are meant to be public. They only open what the server's own rules allow
    const string PublicKey = "sb_publishable_T0jkUUQmPwDwnk8LL6L2Ag_M8ZJdRFO";
    static readonly string Address =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_CHATII_URL") ??
#endif
        "https://jrukaqnilpmsehufizxp.supabase.co";
    public const long MaxFile = 50 * 1024 * 1024;
    const string Offline = "Winii can't reach Chatii. Check your internet connection";

    readonly HttpClient _http = new() { BaseAddress = new Uri(Address), Timeout = TimeSpan.FromMinutes(10) };
    readonly SemaphoreSlim _one = new(1, 1);
    string? _token; DateTime _until; CancellationTokenSource? _live; ClientWebSocket? _socket; int _session;
    /// <summary>Keeps the account signed in. It changes every time it's used.</summary>
    public string? Refresh; public string? Me { get; private set; } public bool Connected { get; private set; }
    public Action<string?> RefreshChanged = _ => { };
    /// <summary>Something arrived: home, message, signal, or "connected" and "lost" for the connection itself. Not on the window's thread.</summary>
    public Action<string, JsonObject> Heard = (_, _) => { };

    async Task<HttpResponseMessage> Go(HttpRequestMessage q, HttpCompletionOption how = HttpCompletionOption.ResponseContentRead)
    {
        q.Headers.TryAddWithoutValidation("apikey", PublicKey);
        try { return await _http.SendAsync(q, how); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException) { throw new ChatiiException(Offline); }
    }
    static StringContent Body(JsonNode what) => new(what.ToJsonString(), Encoding.UTF8, "application/json");
    static JsonNode? Read(string text) { try { return text == "" ? null : JsonNode.Parse(text); } catch (System.Text.Json.JsonException) { return null; } }
    static async Task<JsonNode?> Answer(HttpResponseMessage r)
    {
        var o = Read(await r.Content.ReadAsStringAsync()); if (r.IsSuccessStatusCode) return o;
        // P0001 is one of Chatii's own messages, written for people. Anything else stays general
        var a = o as JsonObject; throw new ChatiiException(a?["code"]?.ToString() == "P0001" ? a["message"]!.ToString() : a?["error"] is JsonValue v && r.RequestMessage!.RequestUri!.AbsolutePath.Contains("/functions/") ? v.ToString()
            : r.StatusCode == HttpStatusCode.TooManyRequests ? "Too many tries. Wait a minute, then try again" : (int)r.StatusCode >= 500 ? "Chatii isn't answering right now. Try again soon" : "Chatii couldn't do that. Try again");
    }

    /// <summary>Joins, or gets back in with a recovery code. Either way there's a new recovery code to write down.</summary>
    public async Task<string> Door(string what, string username, string password, string code, string name)
    {
        using var r = await Go(new(HttpMethod.Post, "/functions/v1/door") { Content = Body(new JsonObject { ["do"] = what, ["username"] = username, ["password"] = password, ["recovery"] = code, ["name"] = name }) });
        return (await Answer(r))?["recovery"]?.ToString() ?? throw new ChatiiException("Chatii couldn't do that. Try again");
    }

    public async Task SignIn(string username, string password)
    {
        using var r = await Go(new(HttpMethod.Post, "/auth/v1/token?grant_type=password") { Content = Body(new JsonObject { ["email"] = username.Trim().TrimStart('@').ToLowerInvariant() + "@chatii.invalid", ["password"] = password }) });
        if (r.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.UnprocessableEntity) throw new ChatiiException("That username and password don't match");
        Take(await Answer(r));
    }
    void Take(JsonNode? o)
    {
        _token = o!["access_token"]!.ToString(); _until = DateTime.UtcNow.AddSeconds(o["expires_in"]?.GetValue<double>() ?? 3600); Me = o["user"]!["id"]!.ToString();
        Refresh = o["refresh_token"]!.ToString(); RefreshChanged(Refresh);
    }

    async Task<string> Token()
    {
        await _one.WaitAsync();
        try
        {
            if (_token != null && _until > DateTime.UtcNow.AddMinutes(2)) return _token;
            if (Refresh == null) throw new ChatiiException("Sign in to Chatii first");
            using var r = await Go(new(HttpMethod.Post, "/auth/v1/token?grant_type=refresh_token") { Content = Body(new JsonObject { ["refresh_token"] = Refresh }) });
            if (r.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) { Forget(); Heard("signedOut", new()); throw new ChatiiException("Sign in to Chatii again"); }
            Take(await Answer(r)); return _token!;
        }
        finally { _one.Release(); }
    }

    void Forget() { Stop(); _token = null; Me = null; Refresh = null; RefreshChanged(null); }
    public async Task SignOut()
    {
        try { var token = await Token(); using var r = await Go(new(HttpMethod.Post, "/auth/v1/logout?scope=local") { Headers = { Authorization = new("Bearer", token) } }); } catch (ChatiiException) { } // signed out here either way
        Forget();
    }

    /// <summary>The other devices can't stay signed in after this. Each one notices within about a minute.</summary>
    public async Task SignOutOthers() { using var r = await Go(await Ask(HttpMethod.Post, "/auth/v1/logout?scope=others")); await Answer(r); }
    /// <summary>Another device may have signed this one out. If so, a new token isn't given, and that signs out here.</summary>
    async Task StillIn()
    {
        using var r = await Go(await Ask(HttpMethod.Get, "/auth/v1/user")); if (r.StatusCode is not (HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)) return;
        _until = default; await Token();
    }

    async Task<HttpRequestMessage> Ask(HttpMethod how, string path, HttpContent? body = null) => new(how, path) { Content = body, Headers = { Authorization = new AuthenticationHeaderValue("Bearer", await Token()) } };
    public async Task<JsonNode?> Do(string name, JsonObject? with = null) { using var r = await Go(await Ask(HttpMethod.Post, "/rest/v1/rpc/" + name, Body(with ?? new()))); return await Answer(r); }
    public async Task<JsonArray> Get(string path) { using var r = await Go(await Ask(HttpMethod.Get, "/rest/v1/" + path)); return await Answer(r) as JsonArray ?? new(); }

    public async Task Upload(string bucket, string path, byte[] data, string type)
    {
        var body = new ByteArrayContent(data); body.Headers.ContentType = new(type);
        using var r = await Go(await Ask(HttpMethod.Post, $"/storage/v1/object/{bucket}/{path}", body));
        if (r.IsSuccessStatusCode) return; var why = await r.Content.ReadAsStringAsync();
        if (why.Contains("Duplicate") || r.StatusCode == HttpStatusCode.Conflict) return; // sent before, when the answer got lost
        throw new ChatiiException(r.StatusCode == HttpStatusCode.RequestEntityTooLarge || why.Contains("maximum") ? "That file is too big" : "The file couldn't be sent. Chatii's free space may be full");
    }
    /// <summary>The file, or null when it isn't there anymore.</summary>
    public async Task<byte[]?> Download(string bucket, string path)
    {
        using var r = await Go(await Ask(HttpMethod.Get, $"/storage/v1/object/authenticated/{bucket}/{path}"), HttpCompletionOption.ResponseHeadersRead);
        if (r.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.BadRequest or HttpStatusCode.Forbidden) return null; if (!r.IsSuccessStatusCode) throw new ChatiiException(Offline);
        if (r.Content.Headers.ContentLength > MaxFile) return null;
        try { return await r.Content.ReadAsByteArrayAsync(); } catch (Exception ex) when (ex is HttpRequestException or IOException) { throw new ChatiiException(Offline); }
    }
    public async Task Remove(string bucket, IEnumerable<string> paths)
    {
        var all = new JsonArray(paths.Select(p => (JsonNode)p).ToArray()); if (all.Count == 0) return;
        using var r = await Go(await Ask(HttpMethod.Delete, "/storage/v1/object/" + bucket, Body(new JsonObject { ["prefixes"] = all })));
    }

    // ---------- live updates: one connection, listening to this account's own channel ----------
    public void Start() { if (_live != null || Refresh == null) return; _live = new(); var me = ++_session; _ = Task.Run(() => Listen(me, _live.Token)); }
    public void Stop() { _live?.Cancel(); _live = null; _session++; Connected = false; }
    public void Dispose() { Stop(); _http.Dispose(); }

    async Task Listen(int session, CancellationToken stop)
    {
        var wait = 1;
        while (!stop.IsCancellationRequested)
        {
            try
            {
                var token = await Token(); using var s = _socket = new ClientWebSocket(); s.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
                using (var slow = CancellationTokenSource.CreateLinkedTokenSource(stop)) { slow.CancelAfter(15000); await s.ConnectAsync(new Uri(Address.Replace("http", "ws") + "/realtime/v1/websocket?vsn=1.0.0&apikey=" + PublicKey), slow.Token); }
                var topic = "realtime:user:" + Me; var turn = new SemaphoreSlim(1, 1); var n = 1; var last = DateTime.UtcNow;
                async Task Tell(string on, string what, JsonObject body)
                {
                    await turn.WaitAsync(stop); try { await s.SendAsync(Encoding.UTF8.GetBytes(new JsonObject { ["topic"] = on, ["event"] = what, ["payload"] = body, ["ref"] = (++n).ToString(), ["join_ref"] = on == topic ? "1" : null }.ToJsonString()), WebSocketMessageType.Text, true, stop); } finally { turn.Release(); }
                }
                await Tell(topic, "phx_join", new() { ["config"] = new JsonObject { ["private"] = true, ["broadcast"] = new JsonObject { ["self"] = false, ["ack"] = false } }, ["access_token"] = token });
                using var end = CancellationTokenSource.CreateLinkedTokenSource(stop);
                var beat = Task.Run(async () =>
                {
                    try
                    {
                        var had = token; var beats = 0;
                        while (!end.IsCancellationRequested)
                        {
                            await Task.Delay(20000, end.Token); if ((DateTime.UtcNow - last).TotalSeconds > 65) { s.Abort(); return; } // went quiet, like after sleep
                            await Tell("phoenix", "heartbeat", new()); if (++beats % 3 == 0) try { await StillIn(); } catch (ChatiiException) when (Refresh != null) { } // offline for a moment
                            var now = await Token(); if (now != had) { had = now; await Tell(topic, "access_token", new() { ["access_token"] = now }); }
                        }
                    }
                    catch (Exception ex) when (ex is OperationCanceledException or ChatiiException or WebSocketException or ObjectDisposedException or InvalidOperationException) { }
                });
                try
                {
                    var part = new byte[32768]; using var whole = new MemoryStream();
                    while (s.State == WebSocketState.Open)
                    {
                        var got = await s.ReceiveAsync(new ArraySegment<byte>(part), stop); if (got.MessageType == WebSocketMessageType.Close) break;
                        whole.Write(part, 0, got.Count); if (whole.Length > 2_000_000) break; if (!got.EndOfMessage) continue;
                        last = DateTime.UtcNow; var m = Read(Encoding.UTF8.GetString(whole.GetBuffer(), 0, (int)whole.Length)) as JsonObject; whole.SetLength(0); if (m?["topic"]?.ToString() != topic) continue;
                        var what = m["event"]?.ToString(); var body = m["payload"] as JsonObject;
                        if (what == "phx_reply" && m["ref"]?.ToString() == "2") { if (body?["status"]?.ToString() != "ok") break; wait = 1; Connected = true; if (session == _session) Heard("connected", new()); }
                        else if (what is "phx_close" or "phx_error") break;
                        else if (what == "broadcast" && session == _session) Heard(body!["event"]!.ToString(), body["payload"] as JsonObject ?? new());
                    }
                }
                finally { end.Cancel(); await beat; }
            }
            catch (Exception ex) when (ex is OperationCanceledException or ChatiiException or WebSocketException or IOException or InvalidOperationException or HttpRequestException) { }
            if (session != _session) return; if (Connected) { Connected = false; Heard("lost", new()); }
            try { await Task.Delay(wait * 1000, stop); } catch (OperationCanceledException) { return; } wait = Math.Min(wait * 2, 60);
        }
    }
}
