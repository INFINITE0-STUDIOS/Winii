using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Winii;

/// <summary>Everything Winii has saved, in one file that can be opened on another computer. Nothing on that computer is overwritten or removed: files are only ever added.</summary>
public static class Transfer
{
    public const string Filter = "Winii transfer|*.winii";
    const int Rounds = 600_000;
    /// <summary>What's inside, shown before anything is imported.</summary>
    public class Info
    {
        public int Format { get; set; } = 1; public DateTime Made { get; set; } public string Home { get; set; } = ""; public string App { get; set; } = "";
        public int Shots { get; set; } public int Notes { get; set; } public int Songs { get; set; } public int Saves { get; set; } public int Art { get; set; } public bool Locked { get; set; }
        /// <summary>Emulator games by id, and where each is inside its console's folder. Their ids come from the whole path, which can be different on the other computer.</summary>
        public Dictionary<string, string> Roms { get; set; } = new();
    }
    /// <summary>Winii's folders, passed in so tests can use others.</summary>
    public record Places(string Data, string Music, string Gallery, string Notes, string Home, string App);

    static readonly string[] Pictures = { ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".ico" }, Songs = { ".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac", ".opus" };
    static readonly string[] Accounts = { "ArtKey", "RetroKey", "DiscordSecret", "DiscordRefresh", "DiscordFriends", "SteamKey", "SpotifyRefresh" }, Names = { "RetroUser", "DiscordApp", "SpotifyApp" };
    static readonly string[] Here = { "screens", "holidayTold", "updateTold", "saveFolder" }; // settings about this computer only

    static IEnumerable<string> Files(string dir, bool deep, params string[] types) => !Directory.Exists(dir) ? Enumerable.Empty<string>() :
        Directory.EnumerateFiles(dir, "*", new EnumerationOptions { RecurseSubdirectories = deep, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint }).Where(f => types.Length == 0 || types.Contains(Path.GetExtension(f).ToLowerInvariant()));
    static string? Text(Store s, string name) => typeof(Store).GetProperty(name)!.GetValue(s) as string;
    static void Set(Store s, string name, string? to) => typeof(Store).GetProperty(name)!.SetValue(s, to);
    public static Store Copy(Store s) => JsonSerializer.Deserialize<Store>(JsonSerializer.Serialize(s, Store.Json), Store.Json)!;
    static byte[] Key(string password, byte[] salt) => Rfc2898DeriveBytes.Pbkdf2(password, salt, Rounds, HashAlgorithmName.SHA256, 32);

    /// <summary>Gets everything ready to write while Winii's own lists can't change, then the rest can be done in the background.</summary>
    public static Func<Action<int>, Info> Export(Store store, IEnumerable<Game> games, Places at, string file, string password)
    {
        var copy = Copy(store); var keys = new Dictionary<string, string>();
        foreach (var k in Accounts) { if (ArtSite.Unlock(Text(copy, k)) is { Length: > 0 } v) keys[k] = v; Set(copy, k, null); }
        foreach (var k in Names) { if (Text(copy, k) is { Length: > 0 } v) keys[k] = v; Set(copy, k, null); } copy.ChatiiRefresh = null;
        var saves = copy.Settings["saveFolder"]?.GetValue<string>(); foreach (var k in Here) copy.Settings.Remove(k); copy.Notes.Clear();
        var info = new Info { Made = DateTime.Now, Home = at.Home, App = at.App, Locked = password != "" && keys.Count > 0 };
        foreach (var g in games.Where(g => g.Rom != null)) if (copy.Systems.Find(s => g.Group == "sys:" + s.Id) is { } sys) info.Roms[g.Id] = Path.GetRelativePath(sys.Folder, g.Rom!);
        return tell =>
        {
            var all = new List<(string File, string As)>(); void Add(string dir, string into, bool deep, params string[] types) { foreach (var f in Files(dir, deep, types)) all.Add((f, into + "/" + Path.GetRelativePath(dir, f).Replace('\\', '/'))); }
            Add(Path.Combine(at.Data, "art"), "art", false, Pictures); Add(Path.Combine(at.Data, "widgets"), "widgets", false, Pictures); info.Art = all.Count;
            Add(at.Gallery, "gallery", false, Gallery.Types); Add(at.Notes, "notes", false, ".md"); Add(at.Music, "music", false, Songs); if (saves != null) Add(saves, "saves", true); all.RemoveAll(x => Path.GetFullPath(x.File).Equals(Path.GetFullPath(file), StringComparison.OrdinalIgnoreCase));
            info.Shots = all.Count(x => x.As.StartsWith("gallery/")); info.Notes = all.Count(x => x.As.StartsWith("notes/")); info.Songs = all.Count(x => x.As.StartsWith("music/")); info.Saves = all.Count(x => x.As.StartsWith("saves/") && x.As.EndsWith("/winii.json"));
            var sizes = all.Select(x => { try { return new FileInfo(x.File).Length; } catch (IOException) { return 0; } }).ToList(); long total = Math.Max(1, sizes.Sum()), done = 0;
            if (new DriveInfo(Path.GetPathRoot(Path.GetFullPath(file))!) is var drive && drive.IsReady && drive.AvailableFreeSpace < total + 20_000_000) throw new Exception("There isn't enough room there for the transfer file");
            var part = file + ".part";
            try
            {
                using (var zip = new ZipArchive(File.Create(part), ZipArchiveMode.Create))
                {
                    void Put(string name, byte[] data) { using var s = zip.CreateEntry(name).Open(); s.Write(data); }
                    Put("winii.json", JsonSerializer.SerializeToUtf8Bytes(info, Store.Json)); Put("library.json", JsonSerializer.SerializeToUtf8Bytes(copy, Store.Json));
                    if (info.Locked)
                    {
                        byte[] salt = RandomNumberGenerator.GetBytes(16), nonce = RandomNumberGenerator.GetBytes(12), tag = new byte[16], plain = JsonSerializer.SerializeToUtf8Bytes(keys), hidden = new byte[plain.Length];
                        using var aes = new AesGcm(Key(password, salt), 16); aes.Encrypt(nonce, plain, hidden, tag); CryptographicOperations.ZeroMemory(plain); Put("accounts.bin", salt.Concat(nonce).Concat(tag).Concat(hidden).ToArray());
                    }
                    for (var i = 0; i < all.Count; i++)
                    {
                        // Pictures and music are already packed as small as they get
                        using (var from = new FileStream(all[i].File, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var into = zip.CreateEntry(all[i].As, all[i].As.StartsWith("saves/") || all[i].As.StartsWith("notes/") ? CompressionLevel.Fastest : CompressionLevel.NoCompression).Open()) from.CopyTo(into);
                        done += sizes[i]; tell((int)(done * 100 / total));
                    }
                }
                File.Move(part, file, true); return info;
            }
            finally { if (File.Exists(part)) File.Delete(part); }
        };
    }

    public static Info Read(string file)
    {
        try
        {
            using var zip = ZipFile.OpenRead(file); var info = Json<Info>(zip, "winii.json"); if (info == null || zip.GetEntry("library.json") == null) throw new Exception("That isn't a Winii transfer file");
            return info.Format > 1 ? throw new Exception("That file is from a newer Winii. Update Winii on this computer first") : info;
        }
        catch (Exception ex) when (ex is InvalidDataException or JsonException) { throw new Exception("That file is damaged or isn't a Winii transfer file"); }
    }
    static T? Json<T>(ZipArchive zip, string name) { if (zip.GetEntry(name) is not { Length: < 100_000_000 } e) return default; using var s = e.Open(); return JsonSerializer.Deserialize<T>(s, Store.Json); }

    /// <summary>The accounts inside, or null if the password is wrong.</summary>
    static Dictionary<string, string>? Open(ZipArchive zip, string password)
    {
        if (zip.GetEntry("accounts.bin") is not { Length: > 44 and < 1_000_000 } e) return new(); using var s = e.Open(); using var m = new MemoryStream(); s.CopyTo(m); var b = m.ToArray(); var plain = new byte[b.Length - 44];
        try { using var aes = new AesGcm(Key(password, b[..16]), 16); aes.Decrypt(b.AsSpan(16, 12), b.AsSpan(44), b.AsSpan(28, 16), plain); return JsonSerializer.Deserialize<Dictionary<string, string>>(plain); }
        catch (CryptographicException) { return null; }
    }

    /// <summary>Adds what's in the file to what's here and gives the result, without saving it. When both have something, the file's is used. A null password leaves the accounts out.</summary>
    public static Store Import(string file, string? password, Store mine, Places at, Action<int> tell)
    {
        var info = Read(file); using var zip = ZipFile.OpenRead(file); var keys = password == null ? new() : Open(zip, password) ?? throw new Exception("That password doesn't match this file");
        if (new DriveInfo(Path.GetPathRoot(at.Data)!) is var drive && drive.IsReady && drive.AvailableFreeSpace < zip.Entries.Sum(e => e.Length) + 20_000_000) throw new Exception("There isn't enough room on this computer for what's in the file");

        // Folders are in different places on another computer, so every path is moved over, and emulator games get the ids they'll have here
        string Moved(string s) { foreach (var (was, now) in new[] { (info.App, at.App), (info.Home, at.Home) }) if (was.Length > 3 && s.StartsWith(was.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) return now.TrimEnd('\\') + s[was.TrimEnd('\\').Length..]; return s; }
        static bool Local(string? p) => p != null && p.Length > 3 && char.IsAsciiLetter(p[0]) && p[1] == ':' && p[2] == '\\';
        var tree = Json<JsonObject>(zip, "library.json")!; var ids = new Dictionary<string, string>();
        foreach (var s in tree["systems"]?.AsArray() ?? new())
        {
            var id = s!["id"]!.ToString(); var folder = Moved(s["folder"]?.ToString() ?? ""); var exe = Moved(s["exe"]?.ToString() ?? "");
            var same = mine.Systems.Find(x => x.Id != id && x.Folder.Equals(folder, StringComparison.OrdinalIgnoreCase) && x.Exe.Equals(exe, StringComparison.OrdinalIgnoreCase)); if (same != null) { ids["sys:" + id] = "sys:" + same.Id; s["id"] = same.Id; }
            foreach (var (rom, inside) in info.Roms.Where(r => r.Key.StartsWith($"rom:{id}:"))) if (Local(folder)) ids[rom] = Scanner.RomId(same?.Id ?? id, Path.Combine(folder, inside));
        }
        foreach (var c in tree["custom"]?.AsArray() ?? new()) if (mine.Custom.Find(x => x.Id != c!["id"]!.ToString() && x.Path.Equals(Moved(c["path"]!.ToString()), StringComparison.OrdinalIgnoreCase)) is { } same) ids[c!["id"]!.ToString()] = same.Id;
        string New(string s) => ids.GetValueOrDefault(s) ?? Moved(s);
        JsonNode? Walk(JsonNode? n) => n switch
        {
            JsonObject o => new JsonObject(o.ToList().DistinctBy(p => New(p.Key)).Select(p => KeyValuePair.Create(Local(p.Key) ? Moved(p.Key).ToLowerInvariant() : New(p.Key), Walk(p.Value))).DistinctBy(p => p.Key)),
            JsonArray a => new JsonArray(a.Select(Walk).ToArray()), JsonValue v when v.TryGetValue<string>(out var s) => JsonValue.Create(New(s)), _ => n?.DeepClone()
        };
        var from = Walk(tree)!.Deserialize<Store>(Store.Json)!; var to = Copy(mine);

        // ---------- the files ----------
        var folderHere = to.Settings["saveFolder"]?.GetValue<string>(); var saves = folderHere ?? Path.Combine(at.Home, "Winii Saves"); var renamed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); long total = Math.Max(1, zip.Entries.Sum(e => e.Length)), done = 0; var gotSaves = false;
        foreach (var e in zip.Entries)
        {
            done += e.Length; tell((int)(done * 100 / total)); var cut = e.FullName.IndexOf('/'); if (cut < 0 || e.Name == "") continue; var kind = e.FullName[..cut]; var name = e.FullName[(cut + 1)..].Replace('/', '\\'); var type = Path.GetExtension(name).ToLowerInvariant();
            var (dir, fine) = kind switch { "art" => (Path.Combine(at.Data, "art"), Pictures.Contains(type)), "widgets" => (Path.Combine(at.Data, "widgets"), Pictures.Contains(type)), "gallery" => (at.Gallery, Gallery.Types.Contains(type)), "notes" => (at.Notes, type == ".md"), "music" => (at.Music, Songs.Contains(type)), "saves" => (saves, true), _ => ("", false) };
            if (!fine || kind != "saves" && name != Path.GetFileName(name)) continue; var full = Path.GetFullPath(Path.Combine(dir, name)); if (!full.StartsWith(Path.GetFullPath(dir).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase) || name.Contains(':')) continue; // never outside its own folder
            Directory.CreateDirectory(Path.GetDirectoryName(full)!); if (kind is "art" or "widgets" or "saves" && File.Exists(full)) continue; gotSaves |= kind == "saves"; var part = full + ".part";
            try
            {
                using (var s = e.Open()) using (var o = File.Create(part)) s.CopyTo(o);
                if (kind == "saves" && e.Name == "winii.json" && JsonNode.Parse(File.ReadAllText(part)) is JsonObject about) File.WriteAllText(part, Walk(about)!.ToJsonString(Store.Json)); // says which game it's for
                if (File.Exists(full)) { if (Same(part, full)) continue; var bare = full[..^type.Length]; for (var i = 2; File.Exists(full); i++) { full = $"{bare} ({i}){type}"; if (File.Exists(full) && Same(part, full)) break; } renamed[kind + "/" + name] = Path.GetFileName(full); if (File.Exists(full)) continue; }
                File.SetLastWriteTimeUtc(part, e.LastWriteTime.UtcDateTime); File.Move(part, full);
            }
            finally { if (File.Exists(part)) File.Delete(part); }
        }
        if (gotSaves) to.Settings["saveFolder"] = saves;
        string Name(string kind, string f) => renamed.GetValueOrDefault(kind + "/" + f) ?? f;

        // ---------- the lists ----------
        var art = Path.Combine(at.Data, "art") + "\\"; string? Pic(string? p) => p != null && Path.GetFullPath(p).StartsWith(art, StringComparison.OrdinalIgnoreCase) && File.Exists(p) ? p : null;
        foreach (var (id, m) in from.Metas)
        {
            (m.Art, m.Logo, m.Banner, m.TopLogo) = (Pic(m.Art), Pic(m.Logo), Pic(m.Banner), Pic(m.TopLogo));
            if (to.Metas.TryGetValue(id, out var had)) { m.Fav |= had.Fav; m.Count = Math.Max(m.Count, had.Count); m.Last = Math.Max(m.Last, had.Last); m.Seconds = Math.Max(m.Seconds, had.Seconds); m.Art ??= had.Art; m.Logo ??= had.Logo; m.Banner ??= had.Banner; m.TopLogo ??= had.TopLogo; m.Name ??= had.Name; m.Seen = Both(m.Seen, had.Seen); }
            to.Metas[id] = m;
        }
        foreach (var (k, v) in from.Settings.ToList()) if (!Here.Contains(k))
            to.Settings[k] = k switch
            {
                "themes" when v is JsonArray a => new JsonArray(a.Concat(to.Settings[k] as JsonArray ?? new()).OfType<JsonObject>().DistinctBy(t => t["id"]?.ToString()).Select(t => t.DeepClone()).ToArray()),
                "songOrder" when v is JsonArray a => new JsonArray(a.Select(x => Name("music", x!.ToString())).Concat((to.Settings[k] as JsonArray ?? new()).Select(x => x!.ToString())).Distinct().Select(x => (JsonNode)x).ToArray()),
                "songOne" when v != null => Name("music", v.ToString()), _ => v?.DeepClone()
            };
        static List<T> Join<T, K>(IEnumerable<T> file, IEnumerable<T> here, Func<T, K> by) => file.Concat(here).DistinctBy(by).ToList(); static List<string> Both(List<string>? a, List<string>? b) => (a ?? new()).Concat(b ?? new()).Distinct().ToList();
        // Only things on a drive of this computer: a file from somewhere else can't make Winii reach across the network
        to.Custom = Join(from.Custom.Where(c => Local(c.Path)), to.Custom, c => c.Id); foreach (var s in from.Systems) if (!Local(s.Folder)) s.Folder = ""; to.Systems = Join(from.Systems.Where(s => Local(s.Exe)), to.Systems, s => s.Id);
        to.Emulators = Join(from.Emulators.Where(e => Local(e.Exe)), to.Emulators, e => e.Exe.ToLowerInvariant()); foreach (var e in to.Emulators) if (!Local(e.Home)) e.Home = null; to.ShopEmulators = Join(from.ShopEmulators, to.ShopEmulators, o => o.Repo.ToLowerInvariant());
        to.Groups = Join(from.Groups, to.Groups, g => g.Id); foreach (var w in from.Widgets) if (w.Note is { } n) w.Note = Name("notes", n); to.Widgets = Join(from.Widgets, to.Widgets, w => w.Id); to.Events = Join(from.Events, to.Events, e => e.Id);
        foreach (var (tab, list) in from.Folders) { var inFile = list.SelectMany(f => f.Games).ToHashSet(); var keep = (to.Folders.GetValueOrDefault(tab) ?? new()).Where(f => list.All(x => x.Id != f.Id)).ToList(); foreach (var f in keep) f.Games.RemoveAll(inFile.Contains); to.Folders[tab] = list.Concat(keep.Where(f => f.Games.Count > 0)).ToList(); }
        foreach (var (tab, picks) in from.Picks) { if (!to.Picks.TryGetValue(tab, out var p)) to.Picks[tab] = p = new(); foreach (var (id, yes) in picks) p[id] = yes; }
        foreach (var (tab, order) in from.Orders) to.Orders[tab] = Both(order, to.Orders.GetValueOrDefault(tab)); foreach (var (id, files) in from.SaveFiles) to.SaveFiles[id] = Both(files.Where(f => Local(f)).ToList(), to.SaveFiles.GetValueOrDefault(id));
        foreach (var (exe, kept) in from.Updates) to.Updates.TryAdd(exe, kept); to.Tabs = from.Tabs.Count == 0 ? to.Tabs : Both(from.Tabs, to.Tabs); to.SpotifyOrder = Both(from.SpotifyOrder, to.SpotifyOrder);
        to.PadFavs = Both(from.PadFavs.Select(f => Name("notes", f)).ToList(), to.PadFavs); to.PhotoFavs = Both(from.PhotoFavs.Select(f => Name("gallery", f)).ToList(), to.PhotoFavs);
        foreach (var k in Accounts) if (keys.TryGetValue(k, out var v)) Set(to, k, ArtSite.Lock(v)); foreach (var k in Names) if (keys.TryGetValue(k, out var v)) Set(to, k, v); // locked to this computer from here on
        return to;
    }

    static bool Same(string a, string b) { if (new FileInfo(a).Length != new FileInfo(b).Length) return false; using var x = File.OpenRead(a); using var y = File.OpenRead(b); return SHA256.HashData(x).AsSpan().SequenceEqual(SHA256.HashData(y)); }
}
