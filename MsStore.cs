using System.Globalization;
using System.Text.Json.Nodes;

namespace Winii;

/// <summary>
/// The Microsoft Store (apps, with games in searches) and the Xbox store (PC games and PC Game Pass), from the public
/// catalogs behind Microsoft's own store pages. Getting or buying anything always happens on their sites or in their apps.
/// </summary>
public static class MsStore
{
    const string PcGamePass = "fdd9e2a7-0fee-49f6-ad69-4354098401ff"; // Microsoft's list named "All PC Games"
    static readonly Dictionary<string, JsonNode> Seen = new(); // products already listed, so opening one is instant
    static string Where => $"gl={Shop.Country}&hl=en-US";

    /// <summary>One shelf. The names are Microsoft's own, apart from "gamepass".</summary>
    public static async Task<List<ShopItem>> Shelf(bool xbox, string name)
    {
        if (name == "gamepass") return await GamePass();
        if (!name.All(char.IsAsciiLetter)) return new();
        return List(await Shop.Get($"https://apps.microsoft.com/api/Reco/GetComputedProductsList?listName={name}&pgNo=1&noItems=24&filteredCategories=AllProducts&mediaType={(xbox ? "games" : "apps")}&{Where}"), xbox);
    }

    public static async Task<List<ShopItem>> Search(bool xbox, string text) =>
        List(await Shop.Get($"https://apps.microsoft.com/api/products/search?query={Uri.EscapeDataString(text)}&mediaType={(xbox ? "games" : "all")}&age=all&price=all&category=all&subscription=all&{Where}"), xbox);

    static List<ShopItem> List(JsonNode? answer, bool xbox)
    {
        var list = new List<ShopItem>();
        foreach (var x in answer?["productsList"] as JsonArray ?? new())
        {
            if (x?["productId"]?.ToString() is not { Length: > 0 } id || (bool?)x["isMoviesOrTVs"] == true || (xbox && (bool?)x["isGame"] == false)) continue;
            id = id.ToUpperInvariant(); lock (Seen) Seen[id] = x;
            var (price, was, off, pass) = Price(x);
            list.Add(new(id, x["title"]?.ToString() ?? "", Picture(x, xbox), price, was, off, pass ? "Game Pass" : null));
        }
        return list.DistinctBy(x => x.Id).ToList();
    }

    static (string Price, string? Was, int Off, bool Pass) Price(JsonNode x)
    {
        var p = x["priceInfo"]; decimal now = (decimal?)(double?)p?["price"] ?? 0, full = (decimal?)(double?)p?["msrp"] ?? 0;
        // Subscriptions and some big programs are "Paid" without saying how much
        if (p == null) return (x["displayPrice"]?.ToString() is { Length: > 0 } said && said != "Included" ? said : "See price", null, 0, x["plaintextPassName"]?.ToString().Contains("Game Pass") == true);
        var off = full > now && now > 0 ? (int)Math.Round((full - now) * 100 / full) : 0;
        return (Money(now), off > 0 ? Money(full) : null, off, x["plaintextPassName"]?.ToString().Contains("Game Pass") == true);
    }

    static string Money(decimal amount) => Shop.Money((long)Math.Round(amount * 100), Currency);
    static string Currency { get { try { return new RegionInfo(Shop.Country).ISOCurrencySymbol; } catch (ArgumentException) { return "USD"; } } }

    /// <summary>Apps look best as their icon, games as wide art.</summary>
    static string Picture(JsonNode x, bool wide)
    {
        string? Find(string kind) => (x["images"] as JsonArray)?.FirstOrDefault(i => i?["imageType"]?.ToString().Equals(kind, StringComparison.OrdinalIgnoreCase) == true)?["url"]?.ToString();
        // Any picture that is really wide, so nothing gets cropped, before falling back to box art
        string? Wide(string list) => (x[list] as JsonArray)?.FirstOrDefault(i => (int?)i?["width"] is > 0 and var w && (int?)i["height"] is > 0 and var h && w > h * 1.5)?["url"]?.ToString();
        var url = (wide || (bool?)x["isGame"] == true ? new[] { Find("TitledHeroArt"), Find("SuperHeroArt"), Find("Hero"), Wide("images"), Wide("previews"), x["boxArtUrl"]?.ToString(), x["posterArtUrl"]?.ToString(), x["iconUrl"]?.ToString() } : new[] { x["iconUrl"]?.ToString(), x["boxArtUrl"]?.ToString() })
            .FirstOrDefault(u => !string.IsNullOrEmpty(u));
        return Sized(url, 640);
    }

    /// <summary>Microsoft's picture server shrinks pictures when asked.</summary>
    static string Sized(string? url, int width)
    {
        if (string.IsNullOrEmpty(url)) return ""; if (url.StartsWith("//")) url = "https:" + url;
        return !Shop.Safe(url) ? "" : url.Contains("store-images") && !url.Contains('?') ? $"{url}?w={width}" : url;
    }

    static async Task<List<ShopItem>> GamePass()
    {
        var ids = (await Shop.Get($"https://catalog.gamepass.com/sigls/v2?id={PcGamePass}&language=en-us&market={Shop.Country}") as JsonArray ?? new()).Select(x => x?["id"]?.ToString()).Where(x => x is { Length: > 0 }).Take(40).ToList();
        var parts = await Task.WhenAll(ids.Chunk(20).Select(some => Catalog(some!)));
        return parts.SelectMany(x => x).ToList();
    }

    static async Task<List<ShopItem>> Catalog(string?[] ids)
    {
        var list = new List<ShopItem>();
        foreach (var x in (await Shop.Get($"https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds={string.Join(",", ids)}&market={Shop.Country}&languages=en-us&MS-CV=0.0"))?["Products"] as JsonArray ?? new())
        {
            var words = x?["LocalizedProperties"]?[0]; var id = x?["ProductId"]?.ToString(); if (words == null || id == null) continue;
            var pictures = words["Images"] as JsonArray ?? new();
            string? Find(params string[] kinds) => kinds.Select(k => pictures.FirstOrDefault(i => i?["ImagePurpose"]?.ToString() == k)?["Uri"]?.ToString()).FirstOrDefault(u => u != null);
            var price = (x!["DisplaySkuAvailabilities"] as JsonArray ?? new()).SelectMany(s => s?["Availabilities"] as JsonArray ?? new()).Where(a => (a?["Actions"] as JsonArray)?.Any(k => k?.ToString() == "Purchase") == true).Select(a => a!["OrderManagementData"]?["Price"]).FirstOrDefault();
            // Reshaped to match the other lists, so one details page serves them all
            var shots = new JsonArray(pictures.Where(i => i?["ImagePurpose"]?.ToString() == "Screenshot").Take(6).Select(i => (JsonNode)new JsonObject { ["url"] = Sized(i!["Uri"]?.ToString(), 1280) }).ToArray());
            var item = new JsonObject
            {
                ["productId"] = id, ["title"] = words["ProductTitle"]?.ToString(), ["description"] = words["ProductDescription"]?.ToString(), ["publisherName"] = words["PublisherName"]?.ToString(), ["isGame"] = true,
                ["boxArtUrl"] = Find("TitledHeroArt", "SuperHeroArt", "BoxArt", "Poster", "Logo"), ["plaintextPassName"] = "PC Game Pass", ["previews"] = shots,
                ["categories"] = x["Properties"]?["Category"] is { } kind ? new JsonArray(kind.ToString()) : new JsonArray(), ["packageFamilyNames"] = new JsonArray(x["Properties"]?["PackageFamilyName"]?.ToString()),
                ["priceInfo"] = new JsonObject { ["price"] = price?["ListPrice"]?.DeepClone(), ["msrp"] = price?["MSRP"]?.DeepClone() }
            };
            lock (Seen) Seen[id.ToUpperInvariant()] = item;
            var (now, was, off, _) = Price(item);
            list.Add(new(id.ToUpperInvariant(), item["title"]?.ToString() ?? "", Sized(item["boxArtUrl"]?.ToString(), 640), price == null ? "Game Pass" : now, was, off, price == null ? null : "Game Pass"));
        }
        return list;
    }

    /// <summary>One product's own page, in the same shape as Steam's.</summary>
    public static object Details(bool xbox, string id)
    {
        JsonNode? x; lock (Seen) Seen.TryGetValue(id, out x); if (x == null) throw new ArtSiteException("Go back and open that one again");
        var (price, was, off, pass) = Price(x);
        var text = Shop.Plain(x["description"]?.ToString()); if (text.Length > 420) text = text[..(text.LastIndexOf(' ', 420) is > 0 and var cut ? cut : 420)] + "…";
        return new
        {
            id, name = x["title"]?.ToString(), picture = Picture(x, xbox), icon = !xbox && (bool?)x["isGame"] != true, text, price = pass && x["priceInfo"]?["price"] == null ? "With Game Pass" : price, was, off, note = pass ? "Included with Game Pass" : null,
            by = x["publisherName"]?.ToString(), date = (string?)null, kinds = (x["categories"] as JsonArray ?? new()).Select(k => k?.ToString()).Where(k => !string.IsNullOrEmpty(k)).Take(4), controller = false,
            families = (x["packageFamilyNames"] as JsonArray ?? new()).Select(f => f?.ToString()).Where(f => !string.IsNullOrEmpty(f)),
            shots = (x["previews"] as JsonArray ?? new()).Select(s => Sized(s?["url"]?.ToString(), 640)).Where(s => s != "").Take(6)
        };
    }
}
