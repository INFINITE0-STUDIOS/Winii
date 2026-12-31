using System.Collections.Concurrent;
using System.IO;
using System.IO.Pipes;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Winii;

public class DiscordException(string message, bool expired = false) : Exception(message) { public bool Expired => expired; } // expired: the user has to approve again

/// <summary>
/// Talks to the Discord app on this PC through its local connection. Showing a status only needs the user's application ID.
/// Servers and calls also need the user to approve Winii inside Discord, using that application's secret.
/// </summary>
public class DiscordLink
{
#if DEBUG
    static readonly string Pipe = Environment.GetEnvironmentVariable("WINII_DISCORD_PIPE") ?? "discord-ipc-";
    static readonly string TokenUrl = Environment.GetEnvironmentVariable("WINII_DISCORD_TOKEN") ?? "https://discord.com/api/oauth2/token";
#else
    const string Pipe = "discord-ipc-", TokenUrl = "https://discord.com/api/oauth2/token";
#endif
    static readonly string[] Scopes = { "identify", "rpc", "rpc.voice.read", "rpc.voice.write" };
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };

    readonly SemaphoreSlim _writing = new(1, 1);
    readonly ConcurrentDictionary<string, TaskCompletionSource<JsonNode?>> _waiting = new();
    NamedPipeClientStream? _pipe;
    CancellationTokenSource? _stop;
    JsonObject? _activity;

    public string? AppId { get; private set; }
    public string? Secret { get; set; }
    public string? Refresh { get; set; }
    public Action<string?>? RefreshChanged { get; set; }
    public bool Connected { get; private set; }  // the Discord app answered
    public bool Approved { get; private set; }   // the user let Winii see servers and calls
    public string? Problem { get; private set; }

    /// <summary>Keeps a connection open for this application ID, coming back whenever Discord is restarted.</summary>
    public void Start(string? appId)
    {
        _stop?.Cancel(); _pipe?.Dispose(); AppId = appId; Problem = null; Connected = Approved = false;
        if (appId == null) return;
        _stop = new CancellationTokenSource(); _ = Task.Run(() => Run(appId, _stop.Token));
    }

    async Task Run(string appId, CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                for (var i = 0; i < 10 && !stop.IsCancellationRequested; i++)
                {
                    var pipe = new NamedPipeClientStream(".", Pipe + i, PipeDirection.InOut, PipeOptions.Asynchronous);
                    try { await pipe.ConnectAsync(150, stop); } catch (Exception ex) when (ex is TimeoutException or IOException) { pipe.Dispose(); continue; }
                    _pipe = pipe;
                    await Write(0, new JsonObject { ["v"] = 1, ["client_id"] = appId });
                    await Listen(pipe, stop);
                    break;
                }
            }
            catch (Exception ex) when (ex is IOException or OperationCanceledException or ObjectDisposedException or InvalidOperationException or JsonException) { }
            if (stop.IsCancellationRequested) return;
            Connected = Approved = false;
            foreach (var w in _waiting.Values) w.TrySetException(new DiscordException("Discord was closed"));
            _waiting.Clear();
            try { await Task.Delay(8000, stop); } catch (OperationCanceledException) { return; }
        }
    }

    async Task Listen(NamedPipeClientStream pipe, CancellationToken stop)
    {
        var head = new byte[8];
        while (true)
        {
            await pipe.ReadExactlyAsync(head, stop);
            int op = BitConverter.ToInt32(head, 0), size = BitConverter.ToInt32(head, 4);
            if (size is < 0 or > 16_000_000) throw new IOException();
            var body = new byte[size]; await pipe.ReadExactlyAsync(body, stop);
            var m = JsonNode.Parse(body);
            if (op == 3) { await Write(4, m!); continue; }
            if (op == 2) { Problem = m?["code"]?.ToString() == "4000" ? "Discord doesn't know that application ID" : m?["message"]?.ToString(); throw new IOException(); }
            if (m?["evt"]?.ToString() == "READY")
            {
                Connected = true; Problem = null;
                _ = SendActivity();
                if (Refresh != null && Secret != null) _ = Quietly(async () => await LogIn(new() { ["grant_type"] = "refresh_token", ["refresh_token"] = Refresh }));
            }
            else if (m?["nonce"]?.ToString() is { } nonce && _waiting.TryRemove(nonce, out var w))
            {
                if (m["evt"]?.ToString() == "ERROR") w.TrySetException(new DiscordException(m["data"]?["message"]?.ToString() ?? "Discord said no"));
                else w.TrySetResult(m["data"]?.DeepClone());
            }
        }
    }

    async Task Write(int op, JsonNode body)
    {
        var text = Encoding.UTF8.GetBytes(body.ToJsonString()); var all = new byte[8 + text.Length];
        BitConverter.TryWriteBytes(all, op); BitConverter.TryWriteBytes(all.AsSpan(4), text.Length); text.CopyTo(all, 8);
        await _writing.WaitAsync();
        try { await _pipe!.WriteAsync(all); await _pipe.FlushAsync(); } finally { _writing.Release(); }
    }

    public async Task<JsonNode?> Ask(string cmd, JsonObject args, int seconds = 10)
    {
        if (!Connected) throw new DiscordException(Problem ?? "Open the Discord app first");
        var nonce = Guid.NewGuid().ToString(); var w = _waiting[nonce] = new(TaskCreationOptions.RunContinuationsAsynchronously);
        try { await Write(1, new JsonObject { ["cmd"] = cmd, ["args"] = args, ["nonce"] = nonce }); return await w.Task.WaitAsync(TimeSpan.FromSeconds(seconds)); }
        catch (TimeoutException) { throw new DiscordException("Discord didn't answer"); }
        catch (Exception ex) when (ex is IOException or ObjectDisposedException or InvalidOperationException) { throw new DiscordException("Discord was closed"); }
        finally { _waiting.TryRemove(nonce, out _); }
    }

    static async Task Quietly(Func<Task> work) { try { await work(); } catch (DiscordException) { } }

    // ---------- status ----------

    public void SetActivity(string? details, string? state, DateTimeOffset? since)
    {
        _activity = details == null ? null : new JsonObject { ["details"] = Fit(details) };
        if (_activity != null && state != null) _activity["state"] = Fit(state);
        if (_activity != null && since != null) _activity["timestamps"] = new JsonObject { ["start"] = since.Value.ToUnixTimeSeconds() };
        if (Connected) _ = SendActivity();
    }

    Task SendActivity() => Quietly(() => Ask("SET_ACTIVITY", new JsonObject { ["pid"] = Environment.ProcessId, ["activity"] = _activity?.DeepClone() }));

    static string Fit(string s) => s.Length > 120 ? s[..120] : s.Length < 2 ? s + " " : s; // Discord's limits

    // ---------- servers and calls ----------

    /// <summary>Shows Discord's own approval window, then signs in with the code it hands back.</summary>
    public async Task Approve()
    {
        if (Secret == null) throw new DiscordException("Add your application's secret in Settings first");
        var answer = await Ask("AUTHORIZE", new JsonObject { ["client_id"] = AppId, ["scopes"] = new JsonArray(Scopes.Select(s => (JsonNode)s).ToArray()) }, 180);
        await LogIn(new() { ["grant_type"] = "authorization_code", ["code"] = answer?["code"]?.ToString() ?? "", ["redirect_uri"] = "http://localhost" });
    }

    async Task LogIn(Dictionary<string, string> form)
    {
        (string Access, string? Refresh) token;
        try { token = await Trade(form); }
        catch (DiscordException ex) when (ex.Expired) { Refresh = null; RefreshChanged?.Invoke(null); throw; }
        Refresh = token.Refresh ?? Refresh; RefreshChanged?.Invoke(Refresh);
        await Ask("AUTHENTICATE", new JsonObject { ["access_token"] = token.Access });
        Approved = true;
    }

    /// <summary>Trades an approval code, or a saved approval, for a key that works for a few days.</summary>
    public async Task<(string Access, string? Refresh)> Trade(Dictionary<string, string> form)
    {
        if (AppId == null) throw new DiscordException("Add your application ID in Discord settings first");
        form["client_id"] = AppId; if (Secret != null) form["client_secret"] = Secret; // friends sign in without it, as a public client
        JsonNode? token; bool ok;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, TokenUrl) { Content = new FormUrlEncodedContent(form) };
            req.Headers.UserAgent.ParseAdd("Winii/1.0");
            using var res = await Http.SendAsync(req); ok = res.IsSuccessStatusCode;
            token = JsonNode.Parse(await res.Content.ReadAsStringAsync());
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { throw new DiscordException("Discord can't be reached right now"); }
        if (ok) return (token?["access_token"]?.ToString() ?? "", token?["refresh_token"]?.ToString());
        var why = token?["error"]?.ToString();
        throw new DiscordException(why == "invalid_client" ? Secret == null ? "The app's owner needs to turn on Public Client on its OAuth2 page" : "Discord didn't accept that secret" : token?["error_description"]?.ToString() ?? "Discord didn't let Winii sign in",
            why == "invalid_grant" && form["grant_type"] == "refresh_token");
    }
}
