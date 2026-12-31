using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Winii;

/// <summary>New versions of Winii itself, from its releases on GitHub.</summary>
public static class SelfUpdate
{
    public const string Repo = "INFINITE0-STUDIOS/Winii"; const string Setup = "Winii-Setup.exe";
    public record Release(Version Version, string Url, long Size, string Hash);

    static readonly HttpClient Http = Make();
    static HttpClient Make() { var h = new HttpClient { Timeout = TimeSpan.FromMinutes(30) }; h.DefaultRequestHeaders.UserAgent.ParseAdd("Winii/" + Text(Mine)); return h; }
    static readonly string Work = Path.Combine(Store.Dir, "updates", "winii");
    static string Api =>
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_GITHUB") ??
#endif
        "https://api.github.com";

    public static Version Mine => typeof(SelfUpdate).Assembly.GetName().Version!;
    public static string Text(Version v) => v.ToString(3);
    static Version? Read(string? tag) => Version.TryParse(tag?.TrimStart('v', 'V'), out var v) ? new Version(v.Major, v.Minor, Math.Max(0, v.Build), 0) : null;

    /// <summary>The newest version, or null if this is it.</summary>
    public static async Task<Release?> Ask()
    {
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(20)); using var res = await Http.GetAsync($"{Api}/repos/{Repo}/releases/latest", stop.Token);
        if (res.StatusCode == System.Net.HttpStatusCode.NotFound) return null; // nothing released yet
        res.EnsureSuccessStatusCode(); var r = JsonNode.Parse(await res.Content.ReadAsStringAsync(stop.Token))!;
        if (Read(r["tag_name"]?.ToString()) is not { } v || v <= Mine) return null;
        var file = r["assets"]?.AsArray().FirstOrDefault(a => a?["name"]?.ToString() == Setup); var hash = file?["digest"]?.ToString() ?? "";
        return file == null || !hash.StartsWith("sha256:") ? null : new Release(v, file["browser_download_url"]!.ToString(), file["size"]!.GetValue<long>(), hash[7..]); // still being put together
    }

    /// <summary>Downloads the setup program and makes sure it's exactly the one GitHub has.</summary>
    public static async Task<string> Get(Release r, Action<int> tell)
    {
        Clean(); Directory.CreateDirectory(Work); var file = Path.Combine(Work, Setup);
        using (var res = await Http.GetAsync(r.Url, HttpCompletionOption.ResponseHeadersRead))
        {
            res.EnsureSuccessStatusCode(); await using var from = await res.Content.ReadAsStreamAsync(); await using var to = File.Create(file); var b = new byte[1 << 17]; long done = 0;
            for (int n; (n = await from.ReadAsync(b)) > 0;) { await to.WriteAsync(b.AsMemory(0, n)); if ((done += n) > r.Size) break; tell((int)(done * 100 / r.Size)); }
        }
        await using (var made = File.OpenRead(file)) if (Convert.ToHexString(await SHA256.HashDataAsync(made)).Equals(r.Hash, StringComparison.OrdinalIgnoreCase)) return file;
        Clean(); throw new Exception("The download didn't match the one on GitHub, so it wasn't used. Try again");
    }
    public static void Clean() { try { if (Directory.Exists(Work)) Directory.Delete(Work, true); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } }
}
