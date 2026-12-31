using System.Collections.Concurrent;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

public record RetroGame(string Name, string File, string? Year, string? By, string? Kind, List<string>? Art = null);
public record EmulatorPage(string Name, string Page, string? Version);

/// <summary>A catalog of console games for browsing: names, box art and facts from libretro's public database, descriptions from Wikipedia.
/// Newer consoles' lists come from Wikidata, with covers from GameTDB and Steam.
/// It has no games to download. Also where each emulator's own makers publish it, with the latest version.</summary>
public static class RetroShop
{
    static readonly HttpClient Http = Make(true), Direct = Make(false);
    static HttpClient Make(bool follow) { var h = new HttpClient(new HttpClientHandler { AllowAutoRedirect = follow, AutomaticDecompression = System.Net.DecompressionMethods.All }) { Timeout = TimeSpan.FromSeconds(30) }; h.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (compatible; Winii/1.0)"); return h; }
    static readonly string Folder = Path.Combine(AppContext.BaseDirectory, "data", "retrolists");
    static readonly ConcurrentDictionary<string, List<RetroGame>> Lists = new();

    static async Task<string> Text(string url, bool needed)
    {
        try { using var res = await Http.GetAsync(url); if (res.IsSuccessStatusCode) return await res.Content.ReadAsStringAsync(); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { }
        return needed ? throw new ArtSiteException("The game list can't be reached right now") : "";
    }

    /// <summary>Every game listed for one console. Kept on this PC for a month.</summary>
    public static async Task<List<RetroGame>> Games(string console)
    {
        if (!Regex.IsMatch(console, @"^[A-Za-z0-9 .+\-]{3,70}$")) throw new ArtSiteException("Winii doesn't know that console");
        if (Lists.TryGetValue(console, out var known)) return known;
        var kept = Path.Combine(Folder, console + ".json");
        try { if (File.Exists(kept) && DateTime.UtcNow - File.GetLastWriteTimeUtc(kept) < TimeSpan.FromDays(30) && JsonSerializer.Deserialize<List<RetroGame>>(await File.ReadAllTextAsync(kept)) is { Count: > 0 } old) return Lists[console] = old; }
        catch (Exception ex) when (ex is IOException or JsonException) { }

        var all = Newer.TryGetValue(console, out var newer) ? await NewerGames(console, newer) : await OlderGames(console);
        if (all.Count == 0) throw new ArtSiteException("There's no list for that console right now");
        try { Directory.CreateDirectory(Folder); await File.WriteAllTextAsync(kept, JsonSerializer.Serialize(all)); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        return Lists[console] = all;
    }

    static async Task<List<RetroGame>> OlderGames(string console, bool needed = true)
    {
        var at = Uri.EscapeDataString(console); Task<string> Facts(string kind) => Text($"https://raw.githubusercontent.com/libretro/libretro-database/master/metadat/{kind}/{at}.dat", false);
        var page = Text($"https://thumbnails.libretro.com/{at}/Named_Boxarts/", needed); var kinds = new[] { "releaseyear", "developer", "publisher", "genre" }; var facts = kinds.Select(Facts).ToArray();
        await Task.WhenAll(facts.Cast<Task>().Append(page));
        return await Task.Run(() => Read(page.Result, kinds.Zip(facts, (k, f) => Pairs(f.Result, k)).ToArray()));
    }

    // ---------- newer consoles ----------
    // Each one's number on Wikidata, its name on GameTDB if that has covers for it, and whether libretro lists some of its games too
    static readonly Dictionary<string, (string Id, string? Covers, bool Listed)> Newer = new()
    {
        ["Nintendo - Nintendo 3DS"] = ("Q203597", "3ds", true), ["Nintendo - Wii U"] = ("Q56942", "wiiu", true), ["Nintendo - Nintendo Switch"] = ("Q19610114", "switch", false), ["Nintendo - Nintendo Switch 2"] = ("Q122761124", null, false),
        ["Sony - PlayStation 3"] = ("Q10683", "ps3", true), ["Sony - PlayStation 4"] = ("Q5014725", null, true), ["Sony - PlayStation 5"] = ("Q63184502", null, false), ["Sony - PlayStation Vita"] = ("Q188808", null, true),
        ["Microsoft - Xbox 360"] = ("Q48263", null, true), ["Microsoft - Xbox One"] = ("Q13361286", null, false), ["Microsoft - Xbox Series"] = ("Q98973368", null, false),
    };
    static readonly HttpClient Slow = new(new HttpClientHandler { AutomaticDecompression = System.Net.DecompressionMethods.All }) { Timeout = TimeSpan.FromSeconds(70) };

    static async Task<List<RetroGame>> NewerGames(string console, (string Id, string? Covers, bool Listed) from)
    {
        var facts = Wikidata(from.Id); var covers = from.Covers == null ? Task.FromResult("") : Text($"https://www.gametdb.com/{from.Covers}tdb.txt?LANG=EN", false); var listed = from.Listed ? OlderGames(console, false) : Task.FromResult(new List<RetroGame>());
        await Task.WhenAll(facts, covers, listed);
        return await Task.Run(() =>
        {
            var codes = new Dictionary<string, List<string>>();
            foreach (var line in covers.Result.Split('\n').Skip(1)) if (line.Split(" = ", 2) is [var code, var title] && Same(title) is { Length: > 0 } k) { if (!codes.TryGetValue(k, out var l)) codes[k] = l = new(); l.Add(code.Trim()); }
            var games = new Dictionary<string, RetroGame>();
            foreach (var g in listed.Result) games.TryAdd(Same(g.Name), g with { Art = new() { $"https://thumbnails.libretro.com/{Uri.EscapeDataString(console)}/Named_Boxarts/{Uri.EscapeDataString(g.File)}.png" } });
            foreach (var g in facts.Result)
            {
                var k = Regex.IsMatch(g.Name, @" \(\d{4}\)$") ? g.Name : Same(g.Name) is { Length: > 0 } s ? s : g.Name;
                games[k] = games.TryGetValue(k, out var had) ? had with { Year = had.Year ?? g.Year, By = had.By ?? g.By, Kind = had.Kind ?? g.Kind, Art = (had.Art ?? new()).Concat(g.Art ?? new()).Distinct().ToList() } : g;
            }
            foreach (var (k, g) in games.ToList()) if (from.Covers != null && codes.TryGetValue(k, out var found)) games[k] = g with { Art = Covers(from.Covers, found).Concat(g.Art ?? new()).ToList() };
            return Sorted(games.Values);
        });
    }

    /// <summary>Where GameTDB keeps a game's cover, American ones first.</summary>
    static IEnumerable<string> Covers(string system, List<string> codes)
    {
        if (system == "switch") return new[] { "US", "EN", "JA" }.Select(r => $"https://art.gametdb.com/switch/coverM/{r}/{codes[0]}.jpg");
        static (int, string)? Region(string system, string code) => (system == "ps3" ? code.ElementAtOrDefault(2) switch { 'U' => 'E', 'E' => 'P', var c => c } : code.ElementAtOrDefault(3)) switch { 'E' => (0, "US"), 'P' => (1, "EN"), 'J' => (2, "JA"), _ => null };
        return codes.Select(c => (c, r: Region(system, c))).Where(x => x.r != null).OrderBy(x => x.r!.Value.Item1).ThenBy(x => x.c.StartsWith('N') ? 1 : 0).GroupBy(x => x.r!.Value.Item1).SelectMany(g => g.Take(2)).Take(4).Select(x => $"https://art.gametdb.com/{system}/coverM/{x.r!.Value.Item2}/{x.c}.jpg");
    }

    /// <summary>One entry per game: the same game listed twice becomes one, while a later game that reuses the name (Doom, God of War) stays, with its year added.</summary>
    static IEnumerable<RetroGame> Apart(IEnumerable<RetroGame> same)
    {
        var kept = new List<RetroGame>(); int Y(RetroGame g) => int.TryParse(g.Year, out var y) ? y : 0;
        foreach (var g in same.OrderBy(g => Y(g) == 0 ? 1 : 0).ThenBy(g => g.Art == null ? 1 : 0).ThenBy(Y)) if (kept.Count == 0 || Y(g) != 0 && g.Art != null && kept.All(k => Math.Abs(Y(k) - Y(g)) > 2)) kept.Add(g);
        var first = kept.Min(Y); return kept.Select(g => Y(g) == first ? g : g with { Name = $"{g.Name} ({g.Year})", File = FileName($"{g.Name} ({g.Year})") });
    }

    static async Task<List<RetroGame>> Wikidata(string id)
    {
        var ask = "SELECT ?g (SAMPLE(?n) AS ?name) (MIN(YEAR(?d)) AS ?year) (MIN(?s) AS ?steam) (MIN(?dn) AS ?by) (MIN(?kn) AS ?kind) (SAMPLE(?w) AS ?wiki) WHERE { ?g wdt:P400 wd:" + id + ". OPTIONAL{?g rdfs:label ?en. FILTER(LANG(?en)=\"en\")} OPTIONAL{?g rdfs:label ?mul. FILTER(LANG(?mul)=\"mul\")} BIND(COALESCE(?en,?mul) AS ?n) FILTER(BOUND(?n)) FILTER NOT EXISTS{?g wdt:P31 wd:Q1066707} FILTER NOT EXISTS{?g wdt:P31 wd:Q7058673} OPTIONAL{?w schema:about ?g; schema:isPartOf <https://en.wikipedia.org/>} "
            + "OPTIONAL{?g wdt:P577 ?d} OPTIONAL{?g wdt:P1733 ?s} OPTIONAL{?g wdt:P178/rdfs:label ?dn. FILTER(LANG(?dn)=\"en\")} OPTIONAL{?g wdt:P136/rdfs:label ?kn. FILTER(LANG(?kn)=\"en\")} } GROUP BY ?g"; // everything released for it, leaving out add-ons and whole series
        JsonNode? found = null;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "https://query.wikidata.org/sparql") { Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["query"] = ask }) }; req.Headers.Accept.ParseAdd("application/sparql-results+json"); req.Headers.UserAgent.ParseAdd("Mozilla/5.0 (compatible; Winii/1.0)");
            using var res = await Slow.SendAsync(req); if (res.IsSuccessStatusCode) found = JsonNode.Parse(await res.Content.ReadAsStringAsync());
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { }
        if (found?["results"]?["bindings"] is not JsonArray rows) throw new ArtSiteException("The game list can't be reached right now");
        return rows.Select(r => { string? V(string k) => r![k]?["value"]?.ToString(); var name = V("name")!; return new RetroGame(name, FileName(name), V("year"), V("by"), Genre(V("kind")), Pictures(V("steam"), V("wiki"))); })
            .GroupBy(g => Same(g.Name) is { Length: > 0 } k ? k : g.Name).SelectMany(Apart).ToList();
    }

    static List<string>? Pictures(string? app, string? wiki)
    {
        var all = new List<string>(); if (app != null && app.All(char.IsAsciiDigit)) { all.Add($"https://cdn.cloudflare.steamstatic.com/steam/apps/{app}/library_600x900.jpg"); all.Add($"https://cdn.cloudflare.steamstatic.com/steam/apps/{app}/header.jpg"); }
        if (wiki != null) all.Add("wiki:" + Uri.UnescapeDataString(wiki[(wiki.LastIndexOf("/wiki/") + 6)..]).Replace('_', ' ')); return all.Count > 0 ? all : null; // the page looks the article's picture up when it gets that far
    }

    // Wikidata has hundreds of kinds, so they're put under the names the older lists use
    static readonly (string Has, string Kind)[] Genres = { ("role-playing", "Role-playing (RPG)"), ("shooter", "Shooter"), ("shoot 'em up", "Shooter"), ("platform", "Platform"), ("metroidvania", "Platform"), ("puzzle", "Puzzle"), ("racing", "Racing"), ("sport", "Sports"), ("football", "Sports"), ("fighting", "Fighting"), ("beat 'em up", "Fighting"), ("visual novel", "Visual novel"), ("strategy", "Strategy"), ("simulat", "Simulation"), ("adventure", "Adventure"), ("action", "Action") };
    static string? Genre(string? kind)
    {
        if (string.IsNullOrWhiteSpace(kind)) return null; var known = Genres.FirstOrDefault(g => kind.Contains(g.Has, StringComparison.OrdinalIgnoreCase)).Kind; if (known != null) return known;
        kind = Regex.Replace(kind, @"\s*(video )?game$", ""); return kind == "" ? null : char.ToUpperInvariant(kind[0]) + kind[1..];
    }

    static string FileName(string name) => Regex.Replace(name, @"[&*/:`<>?\\|""]", "_");
    static string Title(string name) => Regex.Replace(name, @"(\s+Rev \w{1,2})?\s*(\(.*)?$", "").Trim();
    // name -> fact, by exact version and by title alone, plus the names as they're really spelled
    static (Dictionary<string, string> Facts, Dictionary<string, string> Spelled) Pairs(string text, string kind)
    {
        var facts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); var spelled = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match m in Regex.Matches(text, "comment \"(.+)\"\\s+" + kind + " \"(.+)\"")) { var name = m.Groups[1].Value; facts.TryAdd(FileName(name), m.Groups[2].Value); facts.TryAdd(FileName(Title(name)), m.Groups[2].Value); spelled.TryAdd(FileName(Title(name)), Title(name)); }
        return (facts, spelled);
    }

    static List<RetroGame> Read(string page, (Dictionary<string, string> Facts, Dictionary<string, string> Spelled)[] facts)
    {
        var files = Regex.Matches(page, "href=\"([^\"/]+)\\.png\"").Select(m => Uri.UnescapeDataString(m.Groups[1].Value))
            .Where(f => !f.Contains('[') && !Regex.IsMatch(f, @"\((Beta|Proto|Possible Proto|Demo|Sample|Kiosk|Hack|Pirate|Program|Test Program|Aftermarket|Unl|Homebrew|PD|Tech Demo|Debug)\b|Hack\)|Hack by|NES Conversion| Redux\b|Sample ROM", RegexOptions.IgnoreCase));
        static int Region(string f) => Regex.IsMatch(f, @"\([^)]*USA") ? 0 : f.Contains("(World") ? 1 : f.Contains("(Europe") ? 2 : f.Contains("(Japan") ? 4 : 3;
        var games = new List<RetroGame>();
        foreach (var same in files.GroupBy(f => Same(Title(f)) is { Length: > 0 } k ? k : Title(f)))
        {
            // The same game can be listed under a few spellings; the one the database knows wins
            bool Known(string f) => facts.Any(x => x.Facts.ContainsKey(Title(f))); var versions = same.OrderBy(f => Known(f) ? 0 : 1).ThenBy(Region).ThenBy(f => f.Length).ToList(); var title = Title(versions[0]); if (title == "") continue;
            string? Fact(int i) => versions.Append(title).Select(v => facts[i].Facts.GetValueOrDefault(v)).FirstOrDefault(v => v != null);
            var name = facts.Select(f => f.Spelled.GetValueOrDefault(title)).FirstOrDefault(n => n != null) ?? title.Replace(" _ ", " & ").Replace('_', ' ').Trim();
            name = Regex.Replace(name, @"^(.+?), (The|A|An)(?= - |$)", "$2 $1"); // Legend of Zelda, The
            var cut = name.IndexOf(" - ", StringComparison.Ordinal); if (cut > 0) name = name[..cut] + ": " + name[(cut + 3)..];
            games.Add(new(name, versions[0], Fact(0), Fact(1) ?? Fact(2), Fact(3)));
        }
        return Sorted(games);
    }

    static List<RetroGame> Sorted(IEnumerable<RetroGame> games)
    {
        static string Sort(string n) => Regex.Replace(n, @"^(The|A|An) |[^\p{L}\p{N} ]", "", RegexOptions.IgnoreCase);
        return games.OrderBy(g => Sort(g.Name), StringComparer.OrdinalIgnoreCase).ToList();
    }

    static string Same(string s) => Regex.Replace(Regex.Replace(s.ToLowerInvariant(), @"\(.*?\)|\bthe\b|\band\b", ""), @"[^\p{L}\p{N}]", "");

    /// <summary>What Wikipedia says about a game, or nothing if it isn't clearly the same one.</summary>
    public static async Task<string?> About(string name, string console, string? year)
    {
        var found = await Shop.Get("https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=6&prop=extracts&exintro=1&explaintext=1&exlimit=6&gsrsearch=" + Uri.EscapeDataString($"{name} {console} video game"));
        foreach (var p in (found?["query"]?["pages"] as JsonObject ?? new()).Select(p => p.Value!).OrderBy(p => (int?)p["index"] ?? 99))
        {
            var text = Regex.Replace(p["extract"]?.ToString() ?? "", @"\s+", " ").Trim(); if (Same(p["title"]?.ToString() ?? "") != Same(name) || !text.Contains("game")) continue;
            if (int.TryParse(year, out var made) && Regex.Match(text, @"\b(19[789]|20[012])\d\b") is { Success: true } said && Math.Abs(int.Parse(said.Value) - made) > 3) continue; // another game with the same name
            if (text.Length > 700) { var end = text.LastIndexOf(". ", 700, StringComparison.Ordinal); text = end > 200 ? text[..(end + 1)] : text[..700].TrimEnd() + "…"; }
            return text;
        }
        return null;
    }

    // ---------- emulators ----------
    // Each one's own project on GitHub, or its own site and how that site writes its latest version
    static readonly (string Name, string At, string? Look)[] Homes =
    {
        ("Altirra", "https://www.virtualdub.org/altirra.html", @"Altirra (\d+\.\d+)"), ("Amiberry", "BlitterStudio/amiberry", null), ("ares", "ares-emulator/ares", null), ("Azahar", "azahar-emu/azahar", null), ("AzaharPlus", "AzaharPlus/AzaharPlus", null),
        ("BGB", "https://bgb.bircd.org/", @"BGB (\d+\.\d+(?:\.\d+)?)"), ("BigPEmu", "https://www.richwhitehouse.com/jaguar/", null), ("BlastEm", "https://www.retrodev.com/blastem/", null), ("bsnes", "bsnes-emu/bsnes", null), ("Cemu", "cemu-project/Cemu", null),
        ("ColEm", "https://fms.komkon.org/ColEm/", @"ColEm\s+(?:is\s+)?(\d+\.\d+)"), ("Cxbx-Reloaded", "Cxbx-Reloaded/Cxbx-Reloaded", null), ("Demul", "http://demul.emulation64.com/", null), ("DeSmuME", "TASEmulators/desmume", null),
        ("Dolphin", "https://dolphin-emu.org/download/", @"dolphin-(\d{4}[a-z]?)-x64"), ("DuckStation", "stenzek/duckstation", null), ("Eden", "https://eden-emu.dev/", null), ("Eglantine", "Eglantine-Community/Eglantine", null), ("Emulicious", "https://emulicious.net/", null), ("ePSXe", "https://www.epsxe.com/", @"ePSXe (\d+\.\d+\.\d+)"),
        ("FCEUX", "TASEmulators/fceux", null), ("FinalBurn Neo", "finalburnneo/FBNeo", null), ("Flycast", "flyinghead/flycast", null), ("FS-UAE", "FrodeSolheim/fs-uae", null), ("Gearboy", "drhelius/Gearboy", null), ("Gearcoleco", "drhelius/Gearcoleco", null),
        ("Geargrafx", "drhelius/Geargrafx", null), ("Gearlynx", "drhelius/Gearlynx", null), ("Gearsystem", "drhelius/Gearsystem", null), ("Gopher2600", "JetSetIlly/Gopher2600", null), ("Gopher64", "gopher64/gopher64", null), ("jgenesis", "jsgroth/jgenesis", null),
        ("Kega Fusion", "https://www.carpeludum.com/kega-fusion/", @"Kega Fusion (\d+\.\d+)"), ("Kronos", "FCare/Kronos", null), ("KytyPS5", "KytyPS5/KytyPS5", null), ("MAME", "mamedev/mame", null), ("Mednafen", "https://mednafen.github.io/releases/", @"Mednafen (\d+\.\d+\.\d+)"), ("melonDS", "melonDS-emu/melonDS", null),
        ("Mesen", "SourMesen/Mesen2", null), ("mGBA", "mgba-emu/mgba", null), ("Mupen64Plus", "mupen64plus/mupen64plus-core", null), ("Nestopia UE", "0ldsk00l/nestopia", null), ("NO$GBA", "https://problemkaputt.de/gba.htm", @"no\$gba v(\d+\.\d+)"), ("NooDS", "Hydr8gon/NooDS", null),
        ("openMSX", "openMSX/openMSX", null), ("Panda3DS", "wheremyfoodat/Panda3DS", null), ("Parallel Launcher", "https://parallel-launcher.ca/", null), ("PCSX-Redux", "pcsx-redux/pcsx-redux", null), ("PCSX2", "PCSX2/pcsx2", null), ("Play!", "jpd002/Play-", null),
        ("PokeMini", "https://sourceforge.net/projects/pokemini/", @"Last version:?\s*(\d+\.\d+)"), ("PPSSPP", "hrydgard/ppsspp", null), ("PrimeHack", "shiiion/dolphin", null), ("Project64", "https://www.pj64-emu.com/windows-downloads", null), ("puNES", "punesemu/puNES", null),
        ("Redream", "https://redream.io/download", @"v(\d+\.\d+\.\d+)"), ("RetroArch", "libretro/RetroArch", null), ("RMG (Rosalie's Mupen GUI)", "Rosalie241/RMG", null), ("RPCS3", "RPCS3/rpcs3-binaries-win", null), ("SameBoy", "LIJI32/SameBoy", null), ("shadPS4", "shadps4-emu/shadPS4", null),
        ("SharpEmu", "sharpemu/sharpemu", null), ("SkyEmu", "skylersaleh/SkyEmu", null), ("Snes9x", "snes9xgit/snes9x", null), ("Stella", "stella-emu/stella", null), ("VBA-M", "visualboyadvance-m/visualboyadvance-m", null), ("Virtual Jaguar", "https://icculus.org/virtualjaguar/", @"Virtual Jaguar (\d+\.\d+\.\d+)"),
        ("Vita3K", "Vita3K/Vita3K-builds", null), ("WinArcadia", "https://amigan.yatho.com/", null), ("xemu", "xemu-project/xemu", null), ("Xenia", "xenia-project/release-builds-windows", null), ("Xenia Canary", "xenia-canary/xenia-canary-releases", null), ("Ymir", "ymir-emu/Ymir", null),
    };
    static string Page(string at) => at.StartsWith("http") ? at : $"https://github.com/{at}/releases";
    static (DateTime At, List<EmulatorPage> All) _emulators;

    /// <summary>The emulators without their versions, which take a moment to look up.</summary>
    public static List<EmulatorPage> Emulators() => (DateTime.UtcNow - _emulators.At < TimeSpan.FromHours(3) ? _emulators.All : Homes.Select(h => new EmulatorPage(h.Name, Page(h.At), null))).Concat(Own.Select(o => new EmulatorPage(o.Name, Page(o.Repo), null))).ToList();
    /// <summary>The ones the user added with a GitHub link.</summary>
    public static List<OwnEmulator> Own { get; set; } = new();
    static List<(string Name, string At, string? Look)> All => Homes.Concat(Own.Select(o => (o.Name, o.Repo, (string?)null))).ToList();
    /// <summary>The newest download of a fan-made PC version, on its own GitHub page. Only a plain "maker/project" name is accepted, so this can't lead anywhere else.</summary>
    public static string? PortSite(string project) => Regex.IsMatch(project, @"\A[A-Za-z0-9-]+/[A-Za-z0-9._-]+\z") ? $"https://github.com/{project}/releases/latest" : null;
    public static IEnumerable<string> EmulatorNames => All.Select(h => h.Name);
    public static string? HomeOf(string name) => All.FirstOrDefault(h => h.Name == name).At;
    public static async Task<string?> VersionOf(string name) => All.FirstOrDefault(h => h.Name == name) is { Name: not null } h ? (await Look(h.Name, h.At, h.Look)).Version : null;
    public static string? EmulatorSite(string name) => Emulators().FirstOrDefault(e => e.Name == name)?.Page;

    public static async Task<List<EmulatorPage>> Latest()
    {
        using var few = new SemaphoreSlim(8); var own = Task.WhenAll(Own.ToList().Select(o => Look(o.Name, o.Repo, null))); if (DateTime.UtcNow - _emulators.At < TimeSpan.FromHours(3)) return _emulators.All.Concat(await own).ToList();
        var all = await Task.WhenAll(Homes.Select(async h => { await few.WaitAsync(); try { return await Look(h.Name, h.At, h.Look); } finally { few.Release(); } }));
        if (all.Count(e => e.Version != null) > all.Length / 2) _emulators = (DateTime.UtcNow, all.ToList()); return all.Concat(await own).ToList();
    }

    /// <summary>The name of a project's newest version, which GitHub gives by sending its "latest" address on to it.</summary>
    public static async Task<string?> LatestTag(string repo)
    {
        var next = $"{Updates.Web}/{repo}/releases/latest";
        try
        {
            for (var i = 0; i < 4; i++) { using var res = await Direct.GetAsync(next, HttpCompletionOption.ResponseHeadersRead); if (res.Headers.Location is not { } to) return null; next = new Uri(new Uri(next), to).ToString(); if (!next.StartsWith(Updates.Web + "/")) return null; if (next.Contains("/releases/tag/")) return Uri.UnescapeDataString(next[(next.LastIndexOf("/tag/") + 5)..]); }
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { }
        return null;
    }

    static async Task<EmulatorPage> Look(string name, string at, string? look)
    {
        var plain = new EmulatorPage(name, Page(at), null);
        try
        {
            if (at.StartsWith("http")) return look == null ? plain : plain with { Version = await Text(at, false) is var raw && new[] { Regex.Replace(raw, @"<[^>]*>|&nbsp;|\s+", " "), raw }.Select(t => Regex.Match(t, look, RegexOptions.IgnoreCase)).FirstOrDefault(m => m.Success) is { } m ? m.Groups[1].Value : null };
            var next = $"https://github.com/{at}/releases/latest"; // GitHub sends this address on to the newest one
            for (var i = 0; i < 4; i++)
            {
                using var res = await Direct.GetAsync(next, HttpCompletionOption.ResponseHeadersRead); if (res.Headers.Location?.ToString() is not { } to || !to.StartsWith("https://github.com/")) return plain;
                if (to.Contains("/releases/tag/")) return new(name, to, Number(Uri.UnescapeDataString(to[(to.LastIndexOf('/') + 1)..]))); if (to.EndsWith("/releases")) return plain with { Page = to }; next = to;
            }
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { }
        return plain;
    }

    public static string? Number(string tag) => Regex.Match(tag, @"^mame0(\d+)$") is { Success: true } mame ? "0." + mame.Groups[1].Value : tag.StartsWith("build-") ? null
        : Regex.Match(tag, @"\d+(?:[._]\d+)+") is { Success: true } dots ? dots.Value.Replace('_', '.') : Regex.Match(tag, @"^v?(\d+)$") is { Success: true } one ? one.Groups[1].Value : null;
}
