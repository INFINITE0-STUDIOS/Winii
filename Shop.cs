using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

public record ShopItem(string Id, string Name, string Picture, string Price, string? Was, int Off, string? Note, string? Text = null, string? By = null);

/// <summary>Reads Steam's public store and Epic's public list of free games. Buying always happens in Steam or Epic.</summary>
public static class Shop
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };
    static readonly Dictionary<string, (DateTime At, JsonNode? Data)> Cache = new();
    public static string Country => RegionInfo.CurrentRegion.TwoLetterISORegionName is { Length: 2 } c && char.IsLetter(c[0]) ? c : "US";

    public static async Task<JsonNode?> Get(string url)
    {
        if (Cache.TryGetValue(url, out var kept) && DateTime.UtcNow - kept.At < TimeSpan.FromMinutes(10)) return kept.Data;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, url); req.Headers.UserAgent.ParseAdd("Winii/1.0");
            using var res = await Http.SendAsync(req);
            if ((int)res.StatusCode == 429) throw new ArtSiteException("The store is busy. Try again in a few minutes");
            if (!res.IsSuccessStatusCode) throw new ArtSiteException($"The store had a problem ({(int)res.StatusCode})");
            var data = JsonNode.Parse(await res.Content.ReadAsStringAsync()); Cache[url] = (DateTime.UtcNow, data); return data;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { throw new ArtSiteException("The store can't be reached right now"); }
    }

    public static string Money(long cents, string? currency)
    {
        if (cents == 0) return "Free";
        var culture = CultureInfo.GetCultures(CultureTypes.SpecificCultures).FirstOrDefault(c => c.Name.EndsWith("-" + Country) && new RegionInfo(c.Name).ISOCurrencySymbol == currency);
        return culture != null ? (cents / 100m).ToString("C", culture) : $"{cents / 100m:0.00} {currency}";
    }

    public static bool Safe(string? url) => Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https";
    static string Pic(JsonNode? url) => Safe(url?.ToString()) ? url!.ToString() : "";

    /// <summary>One shelf of the Steam shop: specials, top_sellers, new_releases or coming_soon.</summary>
    public static async Task<List<ShopItem>> Shelf(string name)
    {
        var all = await Get($"https://store.steampowered.com/api/featuredcategories?cc={Country}&l=en");
        return (all?[name]?["items"] as JsonArray ?? new()).Select(x =>
        {
            long now = (long?)x!["final_price"] ?? 0, was = (long?)x["original_price"] ?? 0; int off = (int?)x["discount_percent"] ?? 0; var money = x["currency"]?.ToString();
            var soon = name == "coming_soon";
            return new ShopItem(x["id"]!.ToString(), x["name"]?.ToString() ?? "", Pic(x["header_image"] ?? x["large_capsule_image"]), soon ? "Coming soon" : Money(now, money), off > 0 ? Money(was, money) : null, off, null);
        }).DistinctBy(x => x.Id).ToList();
    }

    public static async Task<List<ShopItem>> Search(string text)
    {
        var found = await Get($"https://store.steampowered.com/api/storesearch/?term={Uri.EscapeDataString(text)}&cc={Country}&l=en");
        var pictures = await Pictures((found?["items"] as JsonArray ?? new()).Select(x => x?["id"]?.ToString() ?? "").ToList());
        return (found?["items"] as JsonArray ?? new()).Where(x => x?["type"]?.ToString() == "app").Select(x =>
        {
            var id = x!["id"]!.ToString(); var p = x["price"]; long now = (long?)p?["final"] ?? 0, was = (long?)p?["initial"] ?? 0; var money = p?["currency"]?.ToString();
            return new ShopItem(id, x["name"]?.ToString() ?? "", pictures.GetValueOrDefault(id) ?? Pic(x["tiny_image"]), p == null ? "See details" : Money(now, money), was > now ? Money(was, money) : null, was > now ? (int)((was - now) * 100 / was) : 0, null);
        }).ToList();
    }

    /// <summary>Search results only come with tiny pictures. Steam's catalog knows where each game's full-size one is.</summary>
    static async Task<Dictionary<string, string>> Pictures(List<string> ids)
    {
        var found = new Dictionary<string, string>(); ids = ids.Where(i => i != "" && i.All(char.IsAsciiDigit)).ToList(); if (ids.Count == 0) return found;
        var ask = $"{{\"ids\":[{string.Join(",", ids.Select(i => $"{{\"appid\":{i}}}"))}],\"context\":{{\"language\":\"english\",\"country_code\":\"{Country}\"}},\"data_request\":{{\"include_assets\":true}}}}";
        try
        {
            var all = await Get("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + Uri.EscapeDataString(ask));
            foreach (var x in all?["response"]?["store_items"] as JsonArray ?? new())
                if (x?["assets"]?["header"]?.ToString() is { Length: > 0 } header && x["assets"]!["asset_url_format"]?.ToString() is { } where && x["appid"] is { } app)
                    found[app.ToString()] = "https://shared.akamai.steamstatic.com/store_item_assets/" + where.Replace("${FILENAME}", header);
        }
        catch (ArtSiteException) { } // the tiny pictures still work
        return found;
    }

    /// <summary>Everything on a game's own shop page.</summary>
    public static async Task<object> Details(string id)
    {
        if (!id.All(char.IsAsciiDigit)) throw new ArtSiteException("That game isn't in the store");
        var d = (await Get($"https://store.steampowered.com/api/appdetails?appids={id}&cc={Country}&l=en"))?[id]?["data"] ?? throw new ArtSiteException("Steam has no page for that game in your country");
        var p = d["price_overview"]; var free = (bool?)d["is_free"] == true; var soon = (bool?)d["release_date"]?["coming_soon"] == true;
        return new
        {
            id, name = d["name"]?.ToString(), picture = Pic(d["header_image"]), text = Plain(d["short_description"]?.ToString()),
            price = p != null ? p["final_formatted"]?.ToString() : free ? "Free" : soon ? "Coming soon" : "Not sold on its own", was = (int?)p?["discount_percent"] > 0 ? p!["initial_formatted"]?.ToString() : null, off = (int?)p?["discount_percent"] ?? 0,
            by = string.Join(", ", (d["developers"] as JsonArray ?? new()).Select(x => x?.ToString())), date = d["release_date"]?["date"]?.ToString(),
            kinds = (d["genres"] as JsonArray ?? new()).Select(x => x?["description"]?.ToString()).Take(4), controller = d["controller_support"]?.ToString() == "full",
            shots = (d["screenshots"] as JsonArray ?? new()).Select(x => Pic(x?["path_thumbnail"])).Where(x => x != "").Take(6)
        };
    }

    public static string Plain(string? html) => System.Net.WebUtility.HtmlDecode(Regex.Replace(html ?? "", "<[^>]+>", " ")).Trim();

    /// <summary>Epic's free games: the ones you can claim now, then what's next.</summary>
    public static async Task<List<ShopItem>> EpicFree()
    {
        var all = await Get($"https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country={Country}&allowCountries={Country}");
        var now = new List<ShopItem>(); var next = new List<ShopItem>();
        foreach (var x in all?["data"]?["Catalog"]?["searchStore"]?["elements"] as JsonArray ?? new())
        {
            var pics = (x!["keyImages"] as JsonArray ?? new()).DistinctBy(k => k!["type"]!.ToString() + k["url"]).ToDictionary(k => k!["type"]!.ToString() + k["url"], k => k!);
            string pic = Pic(new[] { "OfferImageWide", "DieselStoreFrontWide", "OfferImageTall" }.Select(t => pics.Values.FirstOrDefault(k => k["type"]!.ToString() == t)?["url"]).FirstOrDefault(u => u != null));
            if (pic != "" && !pic.Contains('?')) pic += "?w=640&h=360&resize=1"; // the originals are huge
            var slug = x["productSlug"]?.ToString() is { Length: > 0 } s && s != "[]" ? s : ((x["offerMappings"] as JsonArray)?.FirstOrDefault() ?? (x["catalogNs"]?["mappings"] as JsonArray)?.FirstOrDefault())?["pageSlug"]?.ToString();
            slug = slug == null ? "" : Regex.Replace(slug.Replace("/home", ""), "[^a-zA-Z0-9-]", "");
            // An offer is free when its price after the discount is 0% of the original.
            (DateTime Start, DateTime End)? Free(string kind) => (x["promotions"]?[kind] as JsonArray ?? new()).SelectMany(p => p?["promotionalOffers"] as JsonArray ?? new())
                .Where(o => (int?)o?["discountSetting"]?["discountPercentage"] == 0).Select(o => ((DateTime, DateTime)?)(((DateTime)o!["startDate"]!).ToLocalTime(), ((DateTime)o["endDate"]!).ToLocalTime())).FirstOrDefault();
            var name = x["title"]?.ToString() ?? ""; var text = Plain(x["description"]?.ToString()); if (text == name) text = "";
            var by = x["seller"]?["name"]?.ToString(); if (by?.Contains("Test Account") == true) by = null; // Epic leaves filler in some offers
            var was = x["price"]?["totalPrice"]?["fmtPrice"]?["originalPrice"]?.ToString();
            if (Free("promotionalOffers") is { } a && a.Start <= DateTime.Now && a.End > DateTime.Now) now.Add(new(slug, name, pic, "Free", was is null or "0" ? null : was, 100, $"Free until {a.End:MMMM d}", text, by));
            else if (Free("upcomingPromotionalOffers") is { } b) next.Add(new(slug, name, pic, "Free soon", null, 0, $"Free on {b.Start:MMMM d}", text, by));
        }
        return now.Concat(next).ToList();
    }
}
