using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Threading;

namespace Winii;

public record Friend(string Id, string Name, string Picture, string Status, string? Playing, int Unread, bool Here);
public record CallView(string Id, string Name, string State, bool Muted);
public record ChatLine(string Id, bool Mine, string Text, long When, bool More, bool Notice);

/// <summary>
/// Friends, direct messages and online status, through Discord's Social SDK (discord_partner_sdk.dll).
/// Everything here runs on the UI thread: a timer pumps the SDK, which then calls back into this class.
/// </summary>
public class DiscordFriends : IDisposable
{
    const int Ready = 3;
    static readonly string[] StatusNames = { "online", "offline", "blocked", "idle", "dnd", "invisible", "online", "offline" };

    readonly DiscordLink _link; // trades sign-in codes, since it holds the application's secret
    readonly DispatcherTimer _pump = new() { Interval = TimeSpan.FromMilliseconds(30) };
    readonly HashSet<Delegate> _alive = new(); // callbacks the SDK still holds must not be garbage collected
    readonly Dictionary<ulong, SortedDictionary<ulong, ChatLine>> _chats = new();
    readonly Dictionary<ulong, int> _unread = new();
    IntPtr _client; ulong _app, _me, _openChat; bool _starting;
    TaskCompletionSource<bool>? _ready;

    public string? Refresh { get; set; }
    public Action<string?>? RefreshChanged { get; set; }
    public Action<string>? ChatChanged { get; set; }
    public bool Connected { get; private set; }

    public DiscordFriends(DiscordLink link) { _link = link; _pump.Tick += (_, _) => Discord_RunCallbacks();
        _patience.Tick += (_, _) => { _patience.Stop(); _ = HangUp(_answered ? "That call has ended" : $"{_withName} didn't answer"); };
    }

    unsafe void Create()
    {
        if (_client != 0) return;
        if (!ulong.TryParse(_link.AppId, out _app)) throw new DiscordException("Add your application ID in Discord settings first");
        try { fixed (IntPtr* c = &_client) Discord_Client_Init(c); }
        catch (Exception ex) when (ex is DllNotFoundException or BadImageFormatException or EntryPointNotFoundException) { _client = 0; throw new DiscordException("Discord's kit is missing from Winii's folder"); }
        fixed (IntPtr* c = &_client)
        {
            Discord_Client_SetApplicationId(c, _app);
            Discord_Client_SetStatusChangedCallback(c, Keep<OnStatus>((status, error, detail, _) => Safe(() =>
            {
                Connected = status == Ready;
                if (Connected) { _me = Me(); _ready?.TrySetResult(true); }
                else if (status == 0 && error != 0) _ready?.TrySetException(new DiscordException("Discord didn't let Winii connect. Try connecting again"));
            })), NoFree, null);
            Discord_Client_SetMessageCreatedCallback(c, Keep<OnMessage>((id, _) => Safe(() => Arrived(id))), NoFree, null);
            Discord_Client_SetTokenExpirationCallback(c, Keep<OnPlain>(data => Safe(() => { _ = Quietly(Renew); })), NoFree, null);
        }
        _pump.Start();
    }

    /// <summary>Signs in with the saved approval, if there is one.</summary>
    public async Task Start()
    {
        if (Connected || _starting || Refresh == null) return;
        _starting = true;
        try { Create(); await Renew(); await Connect(); } finally { _starting = false; }
    }

    async Task Renew() => await UseToken(new() { ["grant_type"] = "refresh_token", ["refresh_token"] = Refresh! });

    /// <summary>Opens Discord's approval window, then signs in.</summary>
    public async Task Approve()
    {
        Create();
        var got = new TaskCompletionSource<(string Code, string Back)>(TaskCreationOptions.RunContinuationsAsynchronously);
        var verifier = AskApproval(got);
        (string Code, string Back) answer;
        try { answer = await got.Task.WaitAsync(TimeSpan.FromMinutes(4)); }
        catch (TimeoutException) { StopApproving(); throw new DiscordException("The approval window timed out"); }
        await UseToken(new() { ["grant_type"] = "authorization_code", ["code"] = answer.Code, ["redirect_uri"] = answer.Back, ["code_verifier"] = verifier });
        await Connect();
    }

    /// <summary>Starts the approval and returns the secret half of its one-time check.</summary>
    unsafe string AskApproval(TaskCompletionSource<(string, string)> got)
    {
        IntPtr args = 0, both = 0, challenge = 0;
        fixed (IntPtr* c = &_client)
        {
            DString v, s;
            Discord_Client_CreateAuthorizationCodeVerifier(c, &both);
            Discord_AuthorizationCodeVerifier_Verifier(&both, &v); var verifier = Take(v);
            Discord_AuthorizationCodeVerifier_Challenge(&both, &challenge);
            Discord_Client_GetDefaultCommunicationScopes(&s);
            Discord_AuthorizationArgs_Init(&args);
            Discord_AuthorizationArgs_SetClientId(&args, _app);
            var scopes = Encoding.UTF8.GetBytes(Take(s));
            fixed (byte* p = scopes) Discord_AuthorizationArgs_SetScopes(&args, new DString { Ptr = p, Size = (nuint)scopes.Length });
            Discord_AuthorizationArgs_SetCodeChallenge(&args, &challenge);
            Discord_Client_Authorize(c, &args, Once<OnCode>(done => (result, code, back, _) =>
            {
                var problem = Problem(result); string a = Take(code), b = Take(back);
                if (problem == null) got.TrySetResult((a, b)); else got.TrySetException(problem);
                done();
            }), NoFree, null);
            Discord_AuthorizationArgs_Drop(&args); Discord_AuthorizationCodeChallenge_Drop(&challenge); Discord_AuthorizationCodeVerifier_Drop(&both);
            return verifier;
        }
    }

    unsafe void StopApproving() { fixed (IntPtr* c = &_client) Discord_Client_AbortAuthorize(c); }

    async Task UseToken(Dictionary<string, string> form)
    {
        (string Access, string? Refresh) token;
        try { token = await _link.Trade(form); }
        catch (DiscordException ex) when (ex.Expired) { Refresh = null; RefreshChanged?.Invoke(null); throw new DiscordException("Discord needs you to connect friends again"); }
        Refresh = token.Refresh ?? Refresh; RefreshChanged?.Invoke(Refresh);
        await GiveToken(token.Access);
    }

    unsafe Task GiveToken(string access) => Call<OnResult>(done => (result, _) => done(Problem(result)),
        (c, cb) => With(access, t => Discord_Client_UpdateToken(c, 1, t, cb, NoFree, null)));

    async Task Connect()
    {
        if (Connected) return;
        _ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
        Open();
        try { await _ready.Task.WaitAsync(TimeSpan.FromSeconds(25)); }
        catch (TimeoutException) { throw new DiscordException("Discord is taking too long to connect. Try again"); }
    }

    unsafe void Open() { fixed (IntPtr* c = &_client) Discord_Client_Connect(c); }

    unsafe ulong Me() { fixed (IntPtr* c = &_client) { IntPtr u; Discord_Client_GetCurrentUser(c, &u); var id = Discord_UserHandle_Id(&u); Discord_UserHandle_Drop(&u); return id; } }

    // ---------- friends and status ----------

    public unsafe string MyStatus()
    {
        if (!Connected) return "offline";
        fixed (IntPtr* c = &_client) { IntPtr u; Discord_Client_GetCurrentUser(c, &u); var s = Name(Discord_UserHandle_Status(&u)); Discord_UserHandle_Drop(&u); return s; }
    }

    static string Name(int status) => status >= 0 && status < StatusNames.Length ? StatusNames[status] : "offline";

    public unsafe Task SetStatus(string status) => Call<OnResult>(done => (result, _) => done(Problem(result)),
        (c, cb) => Discord_Client_SetOnlineStatus(c, status switch { "idle" => 3, "dnd" => 4, "invisible" => 5, _ => 0 }, cb, NoFree, null));

    public unsafe List<Friend> List()
    {
        var list = new List<Friend>(); if (!Connected) return list;
        var here = OnWinii(); Span all;
        fixed (IntPtr* c = &_client) Discord_Client_GetRelationships(c, &all);
        for (nuint i = 0; i < all.Size; i++)
        {
            var r = all.Ptr + i;
            if (Discord_RelationshipHandle_DiscordRelationshipType(r) == 1)
            {
                IntPtr u;
                if (Discord_RelationshipHandle_User(r, &u) != 0)
                {
                    var id = Discord_UserHandle_Id(&u);
                    DString name, pic; Discord_UserHandle_DisplayName(&u, &name); Discord_UserHandle_AvatarUrl(&u, 2, 2, &pic);
                    string? playing = null; IntPtr game;
                    if (Discord_UserHandle_GameActivity(&u, &game) != 0) { DString g; if (Discord_Activity_Details(&game, &g) != 0) playing = Take(g); Discord_Activity_Drop(&game); }
                    list.Add(new Friend(id.ToString(), Take(name), Take(pic), Name(Discord_UserHandle_Status(&u)), playing, _unread.GetValueOrDefault(id), here.Contains(id)));
                    Discord_UserHandle_Drop(&u);
                }
            }
            Discord_RelationshipHandle_Drop(r);
        }
        Discord_Free(all.Ptr);
        return list.OrderBy(f => f.Status == "offline").ThenBy(f => f.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    /// <summary>Friends Discord says are using Winii right now.</summary>
    unsafe HashSet<ulong> OnWinii()
    {
        var ids = new HashSet<ulong>(); Span all;
        fixed (IntPtr* c = &_client) Discord_Client_GetRelationshipsByGroup(c, 0, &all);
        for (nuint i = 0; i < all.Size; i++) { ids.Add(Discord_RelationshipHandle_Id(all.Ptr + i)); Discord_RelationshipHandle_Drop(all.Ptr + i); }
        Discord_Free(all.Ptr); return ids;
    }

    // ---------- voice calls between Winii users ----------
    // A call is a private Discord room. Its random name is sent to the friend inside a direct message, so nobody else can join.

    const string CallKey = "winii_call"; const int RingSeconds = 45;
    readonly Dictionary<ulong, string> _offers = new(); // rooms friends have invited us to
    readonly DispatcherTimer _patience = new();
    CallObject _call; ulong _room, _with; string _withName = ""; bool _joined, _muted, _calling, _answered;

    public Action<string?>? CallChanged { get; set; } // with something to tell the user, if anything
    public Action<string, string>? Ringing { get; set; }
    public Action<string, string, string>? Texted { get; set; } // friend, name, message
    public Action<string, string>? Missed { get; set; }         // called while already in a call

    public CallView? Call_ => _with == 0 ? null : new(_with.ToString(), _withName, _joined ? "connected" : _answered ? "joining" : "ringing", _muted);

    public async Task StartCall(string friend)
    {
        if (_with != 0) throw new DiscordException("You're already in a call");
        var name = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24));
        await Enter(friend, name, answering: false);
        try { await Invite(_with, name); } catch (DiscordException) { await HangUp(null); throw; }
    }

    public async Task Answer(string friend)
    {
        if (!ulong.TryParse(friend, out var id) || !_offers.Remove(id, out var name)) throw new DiscordException("That call has ended");
        if (_with != 0) await HangUp(null);
        await Enter(friend, name, answering: true);
    }

    async Task Enter(string friend, string name, bool answering)
    {
        var who = List().Find(f => f.Id == friend) ?? throw new DiscordException("Connect your friends first");
        (_with, _withName, _joined, _muted, _answered) = (ulong.Parse(friend), who.Name, false, false, answering);
        CallChanged?.Invoke(null);
        try
        {
            ulong room = 0;
            await JoinRoom(name, id => room = id);
            _room = room;
            if (_with == 0) { await Leave(room); return; } // hung up while joining
            if (!Talk()) throw new DiscordException("Discord couldn't start the call");
        }
        catch (DiscordException) { await HangUp(null); throw; }
        _patience.Stop(); _patience.Interval = TimeSpan.FromSeconds(answering ? 20 : RingSeconds); _patience.Start();
    }

    unsafe Task JoinRoom(string name, Action<ulong> joined) => Call<OnSent>(done => (result, id, _) => { joined(id); done(Problem(result)); },
        (c, cb) => With(name, n => Discord_Client_CreateOrJoinLobby(c, n, cb, NoFree, null)));

    unsafe bool Talk()
    {
        CallObject call = default; byte ok;
        fixed (IntPtr* c = &_client) ok = Discord_Client_StartCall(c, _room, &call);
        if (ok == 0) return false;
        _call = call; _calling = true;
        fixed (CallObject* c = &_call)
        {
            Discord_Call_SetParticipantChangedCallback(c, Keep<OnPerson>((id, added, _) => Later(() => Person(id, added != 0))), NoFree, null);
            Discord_Call_SetStatusChangedCallback(c, Keep<OnStatus>((status, error, detail, data) => Later(() =>
            {
                if (!_calling) return;
                if (status == 4) foreach (var id in People()) Person(id, true);
                else if (error != 0) _ = HangUp(error == 5 ? "Discord didn't allow that call" : "The call was cut off");
            })), NoFree, null);
        }
        return true;
    }

    /// <summary>Call events can end the call, which isn't safe to do from inside one, so they run just afterwards.</summary>
    static void Later(Action work) => Safe(() => Dispatcher.CurrentDispatcher.InvokeAsync(() => Safe(work)));

    void Person(ulong id, bool here)
    {
        if (!_calling || id != _with || here == _joined) return;
        if (here) { _joined = true; _patience.Stop(); CallChanged?.Invoke(null); }
        else _ = HangUp($"{_withName} left the call");
    }

    unsafe List<ulong> People()
    {
        var ids = new List<ulong>(); Ids all; if (!_calling) return ids;
        fixed (CallObject* c = &_call) Discord_Call_GetParticipants(c, &all);
        for (nuint i = 0; i < all.Size; i++) ids.Add(all.Ptr[i]);
        Discord_Free(all.Ptr); return ids;
    }

    public unsafe void Mute(bool on)
    {
        if (!_calling) return;
        fixed (CallObject* c = &_call) Discord_Call_SetSelfMute(c, on ? (byte)1 : (byte)0);
        _muted = on; CallChanged?.Invoke(null);
    }

    public async Task HangUp(string? why)
    {
        if (_with == 0) return;
        var room = _room; _patience.Stop(); _joined = false; _with = _room = 0;
        StopTalking(room); CallChanged?.Invoke(why);
        if (room != 0) await Leave(room);
    }

    unsafe void StopTalking(ulong room)
    {
        if (!_calling) return;
        fixed (IntPtr* c = &_client) Discord_Client_EndCall(c, room, Once<OnPlain>(done => data => done()), NoFree, null);
        fixed (CallObject* c = &_call) Discord_Call_Drop(c);
        _call = default; _calling = false;
    }

    unsafe Task Leave(ulong room) => Quietly(() => Leaving(room));
    unsafe Task Leaving(ulong room) => Call<OnResult>(done => (result, _) => done(Problem(result)), (c, cb) => Discord_Client_LeaveLobby(c, room, cb, NoFree, null));

    unsafe Task Invite(ulong friend, string name) => Call<OnSent>(done => (result, _, _) => done(Problem(result)), (c, cb) =>
        With("\U0001F4DE I'm calling you on Winii. Open it to answer.", text => With(CallKey, key => With(name, value =>
        {
            DString k = key, v = value;
            Discord_Client_SendUserMessageWithMetadata(c, friend, text, new Props { Size = 1, Keys = &k, Values = &v }, cb, NoFree, null);
        }))));

    /// <summary>Rings if a new message is a call from a friend.</summary>
    unsafe bool CheckForCall(IntPtr* m, ulong from, long sent)
    {
        Props p; Discord_MessageHandle_Metadata(m, &p); string? name = null;
        for (nuint i = 0; i < p.Size; i++) if (Read(p.Keys[i]) == CallKey) name = Read(p.Values[i]);
        Discord_FreeProperties(p);
        if (name is not { Length: 48 } || !name.All(char.IsAsciiHexDigit)) return false;
        if (Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - sent) > RingSeconds * 1000) return true; // an old one
        if (List().Find(f => f.Id == from.ToString()) is not { } friend) return true; // only friends can ring
        if (_with != 0) { Missed?.Invoke(friend.Id, friend.Name); return true; }
        _offers[from] = name; Ringing?.Invoke(friend.Id, friend.Name); return true;
    }

    static unsafe string Read(DString s) => s.Ptr == null ? "" : Encoding.UTF8.GetString(s.Ptr, (int)s.Size);

    // ---------- messages ----------

    public IEnumerable<ChatLine> Chat(string friend) => ulong.TryParse(friend, out var id) && _chats.TryGetValue(id, out var lines) ? lines.Values : Enumerable.Empty<ChatLine>();

    /// <summary>Marks a chat as the one on screen ("" for none) so Discord doesn't notify twice.</summary>
    public unsafe void Show(string friend)
    {
        _ = ulong.TryParse(friend, out _openChat); _unread.Remove(_openChat);
        if (_client != 0) fixed (IntPtr* c = &_client) Discord_Client_SetShowingChat(c, _openChat != 0 ? (byte)1 : (byte)0);
    }

    /// <summary>Gets recent messages. Discord allows the last 3 days, and none if there is no shared history yet.</summary>
    public unsafe Task Load(string friend)
    {
        var id = ulong.Parse(friend);
        return Call<OnMessages>(done => (result, messages, _) =>
        {
            var missing = Discord_ClientResult_Status(result) == 404; var problem = Problem(result);
            for (nuint i = 0; i < messages.Size; i++) { Save(messages.Ptr + i); Discord_MessageHandle_Drop(messages.Ptr + i); }
            Discord_Free(messages.Ptr);
            done(missing ? null : problem);
        }, (c, cb) => Discord_Client_GetUserMessagesWithLimit(c, id, 50, cb, NoFree, null));
    }

    public unsafe Task Say(string friend, string text)
    {
        var id = ulong.Parse(friend);
        return Call<OnSent>(done => (result, _, _) => done(Problem(result)), (c, cb) => With(text, t => Discord_Client_SendUserMessage(c, id, t, cb, NoFree, null)));
    }

    unsafe void Arrived(ulong message)
    {
        IntPtr m; byte found;
        fixed (IntPtr* c = &_client) found = Discord_Client_GetMessageHandle(c, message, &m);
        if (found == 0) return;
        var (other, line) = Save(&m);
        var call = !line.Mine && !line.Notice && CheckForCall(&m, other, line.When);
        Discord_MessageHandle_Drop(&m);
        if (other == _openChat) ChatChanged?.Invoke(other.ToString());
        else if (!line.Mine && !line.Notice) {
            _unread[other] = _unread.GetValueOrDefault(other) + 1;
            if (!call && List().Find(f => f.Id == other.ToString()) is { } who) Texted?.Invoke(who.Id, who.Name, line.Text.Length > 0 ? line.Text : "Sent a picture or attachment");
        }
    }

    unsafe (ulong, ChatLine) Save(IntPtr* m)
    {
        ulong id = Discord_MessageHandle_Id(m), from = Discord_MessageHandle_AuthorId(m), to = Discord_MessageHandle_RecipientId(m);
        DString text; Discord_MessageHandle_Content(m, &text);
        IntPtr extra; var more = Discord_MessageHandle_AdditionalContent(m, &extra) != 0; if (more) Discord_AdditionalContent_Drop(&extra);
        int kind; var notice = Discord_MessageHandle_DisclosureType(m, &kind) != 0;
        var line = new ChatLine(id.ToString(), from == _me, Take(text), (long)Discord_MessageHandle_SentTimestamp(m), more, notice);
        var other = from == _me ? to : from;
        if (!_chats.TryGetValue(other, out var lines)) _chats[other] = lines = new();
        lines[id] = line;
        return (other, line);
    }

    // ---------- plumbing ----------

    delegate void Finish(Exception? problem);

    /// <summary>Makes one SDK request and waits for its callback.</summary>
    async Task Call<T>(Func<Finish, T> callback, Action<IntPtr, IntPtr> start) where T : Delegate
    {
        if (_client == 0) throw new DiscordException("Connect your friends first");
        var tcs = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously); T? cb = null;
        cb = callback(problem => { if (problem == null) tcs.TrySetResult(); else tcs.TrySetException(problem); _alive.Remove(cb!); });
        _alive.Add(cb);
        Run(start, Marshal.GetFunctionPointerForDelegate(cb));
        try { await tcs.Task.WaitAsync(TimeSpan.FromSeconds(20)); }
        catch (TimeoutException) { throw new DiscordException("Discord didn't answer"); } // the callback stays alive in case it comes late
    }

    unsafe void Run(Action<IntPtr, IntPtr> start, IntPtr cb) { fixed (IntPtr* c = &_client) start((IntPtr)c, cb); }

    IntPtr Keep<T>(T cb) where T : Delegate { _alive.Add(cb); return Marshal.GetFunctionPointerForDelegate(cb); }
    IntPtr Once<T>(Func<Action, T> make) where T : Delegate { T? cb = null; cb = make(() => _alive.Remove(cb!)); return Keep(cb); }

    static async Task Quietly(Func<Task> work) { try { await work(); } catch (DiscordException) { } }

    /// <summary>An exception must never cross back into the SDK: that would end the program.</summary>
    static void Safe(Action work) { try { work(); } catch (Exception ex) { System.Diagnostics.Debug.WriteLine(ex); } }

    /// <summary>Reads and releases a result. Returns null when it worked.</summary>
    static unsafe DiscordException? Problem(IntPtr* result)
    {
        var ok = Discord_ClientResult_Successful(result) != 0; int status = Discord_ClientResult_Status(result);
        DString e; Discord_ClientResult_Error(result, &e); var text = Take(e); Discord_ClientResult_Drop(result);
        if (ok) return null;
        return new DiscordException(status switch
        {
            401 => "Discord needs you to connect friends again",
            429 => "You've reached Discord's message limit for now. Try again later",
            403 => "Discord won't allow that with this person",
            _ => text.Length > 0 ? text : "Discord had a problem"
        });
    }

    static unsafe string Take(DString s) { var t = s.Ptr == null ? "" : Encoding.UTF8.GetString(s.Ptr, (int)s.Size); Discord_Free(s.Ptr); return t; }

    delegate void UseString(DString s);
    static unsafe void With(string text, UseString use) { var b = Encoding.UTF8.GetBytes(text + "\0"); fixed (byte* p = b) use(new DString { Ptr = p, Size = (nuint)(b.Length - 1) }); }

    static readonly unsafe OnPlain Nothing = _ => { };
    static readonly IntPtr NoFree = Marshal.GetFunctionPointerForDelegate(Nothing);

    public unsafe void Dispose()
    {
        if (_client != 0 && _with != 0) { StopTalking(_room); _with = 0; }
        _pump.Stop(); _patience.Stop(); Connected = false; if (_client == 0) return;
        fixed (IntPtr* c = &_client) { Discord_Client_Disconnect(c); Discord_Client_Drop(c); }
        _client = 0; _chats.Clear(); _unread.Clear();
    }

    // ---------- definitions from cdiscord.h. SDK objects are structs holding one pointer (except calls), passed by address ----------

    [StructLayout(LayoutKind.Sequential)] unsafe struct DString { public byte* Ptr; public nuint Size; }
    [StructLayout(LayoutKind.Sequential)] unsafe struct Span { public IntPtr* Ptr; public nuint Size; }

    [StructLayout(LayoutKind.Sequential)] struct CallObject { public IntPtr A, B, C; } // the one object that is three pointers wide
    [StructLayout(LayoutKind.Sequential)] unsafe struct Ids { public ulong* Ptr; public nuint Size; }
    [StructLayout(LayoutKind.Sequential)] unsafe struct Props { public nuint Size; public DString* Keys; public DString* Values; }

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnPerson(ulong id, byte added, void* data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnPlain(void* data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnResult(IntPtr* result, void* data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnCode(IntPtr* result, DString code, DString redirect, void* data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnStatus(int status, int error, int detail, void* data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnMessage(ulong id, void* data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnSent(IntPtr* result, ulong id, void* data);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] unsafe delegate void OnMessages(IntPtr* result, Span messages, void* data);

    const string Dll = "discord_partner_sdk"; const CallingConvention C = CallingConvention.Cdecl;
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_RunCallbacks();
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Free(void* p);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_FreeProperties(Props p);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_GetRelationshipsByGroup(IntPtr* c, int group, Span* all);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe ulong Discord_RelationshipHandle_Id(IntPtr* r);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_CreateOrJoinLobby(IntPtr c, DString secret, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_LeaveLobby(IntPtr c, ulong lobby, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_Client_StartCall(IntPtr* c, ulong lobby, CallObject* call);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_EndCall(IntPtr* c, ulong lobby, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SendUserMessageWithMetadata(IntPtr c, ulong user, DString text, Props extra, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_MessageHandle_Metadata(IntPtr* m, Props* p);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Call_Drop(CallObject* c);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Call_GetParticipants(CallObject* c, Ids* all);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Call_SetSelfMute(CallObject* c, byte on);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Call_SetParticipantChangedCallback(CallObject* c, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Call_SetStatusChangedCallback(CallObject* c, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_Init(IntPtr* c);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_Drop(IntPtr* c);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_Connect(IntPtr* c);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_Disconnect(IntPtr* c);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_AbortAuthorize(IntPtr* c);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SetApplicationId(IntPtr* c, ulong id);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SetShowingChat(IntPtr* c, byte on);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_GetCurrentUser(IntPtr* c, IntPtr* user);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_GetRelationships(IntPtr* c, Span* all);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_Client_GetMessageHandle(IntPtr* c, ulong id, IntPtr* message);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_GetDefaultCommunicationScopes(DString* s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_CreateAuthorizationCodeVerifier(IntPtr* c, IntPtr* v);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_Authorize(IntPtr* c, IntPtr* args, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SetStatusChangedCallback(IntPtr* c, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SetMessageCreatedCallback(IntPtr* c, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SetTokenExpirationCallback(IntPtr* c, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_UpdateToken(IntPtr c, int kind, DString token, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SetOnlineStatus(IntPtr c, int status, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_GetUserMessagesWithLimit(IntPtr c, ulong user, int limit, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Client_SendUserMessage(IntPtr c, ulong user, DString text, IntPtr cb, IntPtr free, void* data);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationArgs_Init(IntPtr* a);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationArgs_Drop(IntPtr* a);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationArgs_SetClientId(IntPtr* a, ulong id);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationArgs_SetScopes(IntPtr* a, DString s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationArgs_SetCodeChallenge(IntPtr* a, IntPtr* challenge);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationCodeVerifier_Verifier(IntPtr* v, DString* s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationCodeVerifier_Challenge(IntPtr* v, IntPtr* challenge);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationCodeVerifier_Drop(IntPtr* v);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AuthorizationCodeChallenge_Drop(IntPtr* c);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_ClientResult_Successful(IntPtr* r);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe int Discord_ClientResult_Status(IntPtr* r);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_ClientResult_Error(IntPtr* r, DString* s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_ClientResult_Drop(IntPtr* r);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe int Discord_RelationshipHandle_DiscordRelationshipType(IntPtr* r);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_RelationshipHandle_User(IntPtr* r, IntPtr* user);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_RelationshipHandle_Drop(IntPtr* r);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe ulong Discord_UserHandle_Id(IntPtr* u);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe int Discord_UserHandle_Status(IntPtr* u);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_UserHandle_DisplayName(IntPtr* u, DString* s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_UserHandle_AvatarUrl(IntPtr* u, int moving, int still, DString* s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_UserHandle_GameActivity(IntPtr* u, IntPtr* activity);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_UserHandle_Drop(IntPtr* u);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_Activity_Details(IntPtr* a, DString* s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_Activity_Drop(IntPtr* a);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe ulong Discord_MessageHandle_Id(IntPtr* m);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe ulong Discord_MessageHandle_AuthorId(IntPtr* m);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe ulong Discord_MessageHandle_RecipientId(IntPtr* m);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe ulong Discord_MessageHandle_SentTimestamp(IntPtr* m);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_MessageHandle_Content(IntPtr* m, DString* s);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_MessageHandle_AdditionalContent(IntPtr* m, IntPtr* extra);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe byte Discord_MessageHandle_DisclosureType(IntPtr* m, int* kind);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_MessageHandle_Drop(IntPtr* m);
    [DllImport(Dll, CallingConvention = C)] static extern unsafe void Discord_AdditionalContent_Drop(IntPtr* a);
}
