using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Winii;

public class Meta { public bool Fav { get; set; } public bool Hidden { get; set; } public int Count { get; set; } public long Last { get; set; } public string? Art { get; set; } public string? Logo { get; set; } public double Seconds { get; set; }
    public bool ArtTried { get; set; }  // already looked online for missing art
    public string? Banner { get; set; } // wide picture for the game page
    public string? Name { get; set; }   // what the user calls it, if they renamed it
    public string? TopLogo { get; set; } // logo found automatically; one the user chose is in Logo
    public bool LogoTried { get; set; }
    public bool BannerTried { get; set; }
    public bool TitleChecked { get; set; } // see IsUntitledPick
    public List<string>? Seen { get; set; } // achievements already known to be earned
    public bool NoAutoArt { get; set; } // the user went back to the original, so leave it alone
}
public class CustomGroup { public string Id { get; set; } = ""; public string Name { get; set; } = ""; public List<string> Games { get; set; } = new(); }
public class CustomGame { public string Id { get; set; } = ""; public string Name { get; set; } = ""; public string Path { get; set; } = ""; }
public class Folder { public string Id { get; set; } = ""; public string Name { get; set; } = ""; public List<string> Games { get; set; } = new(); }
/// <summary>A notification. Target is a game id or a friend id, depending on its kind: achievement, download, message or missed.</summary>
public class Note { public string Id { get; set; } = ""; public string Kind { get; set; } = ""; public string Title { get; set; } = ""; public string Text { get; set; } = ""; public string Target { get; set; } = ""; public long When { get; set; } public bool Seen { get; set; } }
/// <summary>Something in the grid that isn't an app. The picture's shown part is a point (X, Y from 0 to 1) and a zoom.</summary>
public class Widget { public string Id { get; set; } = ""; public string Tab { get; set; } = "all"; public string Kind { get; set; } = ""; public int W { get; set; } = 1; public int H { get; set; } = 1; public int Page { get; set; } public string Name { get; set; } = ""; public string? File { get; set; } public string? Note { get; set; } public List<Shot>? Shots { get; set; } public double Every { get; set; } = 10; public double X { get; set; } = .5; public double Y { get; set; } = .5; public double Z { get; set; } = 1; }
/// <summary>One picture in an album, with its own crop.</summary>
public class Shot { public string File { get; set; } = ""; public double X { get; set; } = .5; public double Y { get; set; } = .5; public double Z { get; set; } = 1; }
public class EmuSystem
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Exe { get; set; } = "";
    public string Args { get; set; } = "{rom}";
    public string Folder { get; set; } = "";
    public string Exts { get; set; } = "";
}

/// <summary>Everything the user changes, kept in data\library.json beside the program.</summary>
public class Store
{
    public static readonly string Dir = Path.Combine(AppContext.BaseDirectory, "data");
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = false };
    static readonly string File_ = Path.Combine(Dir, "library.json");

    public JsonObject Settings { get; set; } = new();
    public Dictionary<string, Meta> Metas { get; set; } = new();
    public List<CustomGame> Custom { get; set; } = new();
    public List<EmuSystem> Systems { get; set; } = new();
    public List<CustomGroup> Groups { get; set; } = new();
    public Dictionary<string, List<Folder>> Folders { get; set; } = new(); // group -> its folders
    public string? RetroUser { get; set; }
    public string? RetroKey { get; set; } // RetroAchievements key, encrypted
    public string? DiscordApp { get; set; }
    public string? DiscordSecret { get; set; }  // encrypted
    public string? DiscordRefresh { get; set; } // encrypted
    public string? DiscordFriends { get; set; } // approval for friends and texting, encrypted
    public string? SteamKey { get; set; } // encrypted
    public string? ChatiiRefresh { get; set; } // keeps Chatii signed in, encrypted. It only works on one computer, so it isn't transferred
    public string? SpotifyApp { get; set; }
    public string? SpotifyRefresh { get; set; } // encrypted
    public List<Widget> Widgets { get; set; } = new();
    public List<CalEvent> Events { get; set; } = new(); // the calendar
    public List<string> PadFavs { get; set; } = new(); // favorite notes, by file name
    public List<string> PhotoFavs { get; set; } = new(); // favorite screenshots, by file name
    public List<string> SpotifyOrder { get; set; } = new(); // the playlists, how the user arranged them. Spotify has no way to save this
    public Dictionary<string, Kept> Updates { get; set; } = new(); // emulators and PC versions, by program
    public List<Added> Emulators { get; set; } = new(); // ones Winii installed or the user pointed out
    public List<OwnEmulator> ShopEmulators { get; set; } = new(); // ones the user added to the shop
    public Dictionary<string, List<string>> SaveFiles { get; set; } = new(); // each game's save files, learned while it was played
    public List<Note> Notes { get; set; } = new(); // newest first
    /// <summary>What the user added to (true) or took out of (false) the automatic groups: group, then game or app.</summary>
    public Dictionary<string, Dictionary<string, bool>> Picks { get; set; } = new();
    public string? ArtKey { get; set; } // SteamGridDB key, encrypted
    public List<string> Tabs { get; set; } = new(); // order of the groups themselves
    public Dictionary<string, List<string>> Orders { get; set; } = new(); // group -> game ids, once the user has moved something

    public Meta Meta(string id) => Metas.TryGetValue(id, out var m) ? m : Metas[id] = new Meta();

    public static Store Load()
    {
        Directory.CreateDirectory(Dir);
        if (!File.Exists(File_)) return new Store();
        try { var good = JsonSerializer.Deserialize<Store>(Retry(() => File.ReadAllText(File_)), Json) ?? throw new JsonException(); try { File.Copy(File_, Backup, true); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } return good; }
        catch (JsonException)
        {
            Retry(() => { File.Move(File_, File_ + ".broken", true); return 0; }); // keep the damaged file rather than overwrite it
            try { if (File.Exists(Backup) && JsonSerializer.Deserialize<Store>(File.ReadAllText(Backup), Json) is { } before) { before.Save(); return before; } } catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException) { }
            return new Store();
        }
    }

    static readonly string Backup = Path.Combine(Dir, "library.backup.json"); // how it was the last time Winii opened
    /// <summary>Antivirus and backup programs can hold a file for a moment.</summary>
    static T Retry<T>(Func<T> f) { for (var i = 0; ; i++) try { return f(); } catch (Exception ex) when (i < 8 && ex is IOException or UnauthorizedAccessException) { Thread.Sleep(40); } }

    bool _done;
    /// <summary>Writes another set in this one's place. This one can't be saved over it anymore, since Winii starts again right after.</summary>
    public void ReplaceWith(Store other)
    {
        Save(); File.Copy(File_, Path.Combine(Dir, "library.before-import.json"), true); _done = true; other.Save();
    }

    public void Save()
    {
        if (_done) return;
        var tmp = File_ + ".tmp";
        var data = JsonSerializer.SerializeToUtf8Bytes(this, Json);
        // Onto the disk before it takes the old one's place, so losing power halfway can't leave an empty file
        Retry(() => { using (var o = File.Create(tmp)) { o.Write(data); o.Flush(true); } File.Move(tmp, File_, true); return 0; });
    }
}
