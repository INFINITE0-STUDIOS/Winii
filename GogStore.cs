using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

/// <summary>Reads GOG's public store. Buying always happens on GOG.</summary>
public static class GogStore
{
    static readonly Dictionary<string, JsonNode> Seen = new(); // what the lists said about each game, for its own page

    static async Task<List<ShopItem>> List(string ask)
    {
        string money; try { money = new RegionInfo(Shop.Country).ISOCurrencySymbol; } catch (ArgumentException) { money = "USD"; }
        var all = await Shop.Get($"https://catalog.gog.com/v1/catalog?limit=40&productType=in:game,pack&countryCode={Shop.Country}&currencyCode={money}&locale=en-US&{ask}");
        var found = new List<ShopItem>();
        foreach (var x in all?["products"] as JsonArray ?? new())
        {
            if (x?["id"]?.ToString() is not { Length: > 0 } id) continue; Seen[id] = x;
            var (price, was, off) = Price(x); found.Add(new(id, x["title"]?.ToString() ?? "", Pic(x["coverHorizontal"]), price, was, off, null));
        }
        return found.DistinctBy(x => x.Id).ToList();
    }

    /// <summary>One shelf: discounted, bestselling, new or upcoming.</summary>
    public static Task<List<ShopItem>> Shelf(string name) => List(name switch
    {
        "discounted" => "order=desc:trending&discounted=eq:true",
        "new" => "order=desc:releaseDate&releaseStatuses=in:new-arrival",
        "upcoming" => "order=desc:trending&releaseStatuses=in:upcoming",
        _ => "order=desc:bestselling"
    });

    public static Task<List<ShopItem>> Search(string text) => List("order=desc:score&query=" + Uri.EscapeDataString("like:" + text));

    static (string Price, string? Was, int Off) Price(JsonNode x)
    {
        if (x["productState"]?.ToString() == "coming-soon") return ("Coming soon", null, 0);
        var p = x["price"]; if (p?["final"]?.ToString() is not { Length: > 0 } now) return ("See price", null, 0);
        if (decimal.TryParse(p["finalMoney"]?["amount"]?.ToString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var cost) && cost == 0) now = "Free";
        var off = int.TryParse(Regex.Match(p["discount"]?.ToString() ?? "", @"\d+").Value, out var n) ? n : 0;
        return (now, off > 0 ? p["base"]?.ToString() : null, off);
    }

    // The full-size covers are huge, so ask for the size the shop shows
    static string Pic(JsonNode? url) => Shop.Safe(url?.ToString()) ? Regex.Replace(url!.ToString(), @"(_\{formatter\})?\.(png|jpe?g|webp)$", "_product_card_v2_mobile_slider_639.jpg") : "";

    public static async Task<object> Details(string id)
    {
        if (!id.All(char.IsAsciiDigit) || !Seen.TryGetValue(id, out var x)) throw new ArtSiteException("That game isn't in the store");
        var more = await Shop.Get($"https://api.gog.com/products/{id}?expand=description&locale=en-US");
        // Some descriptions start with ads set apart by lines, so use the longest part, without footnotes
        string Clean(string part) => Regex.Split(more?["description"]?[part]?.ToString() ?? "", "<hr[^>]*>").Select(t => string.Join(" ", Regex.Split(t, @"</p>|</li>|<br\s*/?>").Select(l => Regex.Replace(Shop.Plain(l), @"\s+", " ")).Where(l => l != "" && l[0] != '*' && !l.StartsWith("product_feature_")))).OrderByDescending(t => t.Length).FirstOrDefault() ?? "";
        var text = Clean("lead"); if (text.Length < 80 && Clean("full") is { Length: > 0 } full) text = full;
        if (text.Length > 600) { var end = text.LastIndexOf(". ", 600); text = end > 200 ? text[..(end + 1)] : text[..600].TrimEnd() + "…"; }
        var (price, was, off) = Price(x); IEnumerable<string> Names(string key) => (x[key] as JsonArray ?? new()).Select(n => (n is JsonObject ? n["name"] : n)?.ToString() ?? "").Where(n => n != "");
        return new
        {
            id, slug = x["slug"]?.ToString() ?? "", name = x["title"]?.ToString(), picture = Pic(x["coverHorizontal"]), text, price, was, off,
            by = string.Join(", ", Names("developers")), date = DateTime.TryParseExact(x["releaseDate"]?.ToString(), "yyyy.MM.dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ? day.ToString("MMM d, yyyy", CultureInfo.GetCultureInfo("en-US")) : null,
            kinds = Names("genres").Take(4), controller = Names("features").Contains("Controller support"), shots = (x["screenshots"] as JsonArray ?? new()).Select(Pic).Where(s => s != "").Take(6)
        };
    }
}
