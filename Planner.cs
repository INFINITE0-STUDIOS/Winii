using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Winii;

/// <summary>Something on the calendar. Date is 2026-12-30, Time is 15:00 or blank for all day, Remind is minutes before (-1 for no reminder).</summary>
public class CalEvent
{
    public string Id { get; set; } = ""; public string Name { get; set; } = ""; public string Date { get; set; } = ""; public string Time { get; set; } = ""; public int Remind { get; set; } = -1;
    public string Repeat { get; set; } = ""; public int Color { get; set; } public string Notes { get; set; } = ""; public string App { get; set; } = "";
    public DateTime Reminded { get; set; } // the last reminder already given

    public bool On(DateTime day)
    {
        if (!Start(out var first) || day.Date < first.Date) return false; int Day(int month) => Math.Min(first.Day, DateTime.DaysInMonth(day.Year, month));
        return Repeat switch { "daily" => true, "weekly" => (day.Date - first.Date).Days % 7 == 0, "monthly" => day.Day == Day(day.Month), "yearly" => day.Month == first.Month && day.Day == Day(first.Month), _ => day.Date == first.Date };
    }
    /// <summary>All-day events count from 9 in the morning, so their reminders don't come at midnight.</summary>
    public bool Start(out DateTime at) => DateTime.TryParseExact($"{Date} {(Time == "" ? "09:00" : Time)}", "yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out at);

    /// <summary>The newest occurrence whose reminder time has come.</summary>
    public DateTime? Due(DateTime now)
    {
        if (Remind < 0 || !Start(out var first)) return null; var latest = now.AddMinutes(Remind);
        for (var day = latest.Date; day >= first.Date && (latest.Date - day).Days < 370; day = day.AddDays(-1)) if (On(day) && day + first.TimeOfDay <= latest) return day + first.TimeOfDay;
        return Repeat == "" && first <= latest ? first : null;
    }
}

/// <summary>Weather from Open-Meteo, which needs no account. It's sent a city's name or a rounded spot on the map, nothing else.</summary>
public static class Weather
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(15) };
    static readonly Dictionary<string, (DateTime At, JsonNode Data)> Kept = new();
    static async Task<JsonNode> Get(string url)
    {
        if (Kept.TryGetValue(url, out var k) && DateTime.UtcNow - k.At < TimeSpan.FromMinutes(10)) return k.Data;
        try { var data = JsonNode.Parse(await Http.GetStringAsync(url))!; Kept[url] = (DateTime.UtcNow, data); return data; }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException) { throw new ArtSiteException("The weather can't be reached right now. Check your connection"); }
    }
    public static async Task<object> Find(string name) => ((await Get("https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&format=json&name=" + Uri.EscapeDataString(name)))["results"] as JsonArray ?? new())
        .Select(x => new { name = x!["name"]?.ToString(), region = string.Join(", ", new[] { x["admin1"]?.ToString(), x["country"]?.ToString() }.Where(s => !string.IsNullOrEmpty(s) && s != x["name"]?.ToString())), lat = (double)x["latitude"]!, lon = (double)x["longitude"]! }).ToList();
    public static Task<JsonNode> Forecast(double lat, double lon, bool metric) => Get(FormattableString.Invariant($"https://api.open-meteo.com/v1/forecast?latitude={lat:0.00}&longitude={lon:0.00}") +
        "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,is_day,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max&forecast_days=7&forecast_hours=24&timezone=auto"
        + (metric ? "" : "&temperature_unit=fahrenheit&wind_speed_unit=mph"));

    /// <summary>Where Windows says this PC is, or null when location is turned off.</summary>
    public static async Task<(double Lat, double Lon)?> Here()
    {
        try
        {
            if (await Windows.Devices.Geolocation.Geolocator.RequestAccessAsync() != Windows.Devices.Geolocation.GeolocationAccessStatus.Allowed) return null;
            var p = (await new Windows.Devices.Geolocation.Geolocator().GetGeopositionAsync(TimeSpan.FromHours(1), TimeSpan.FromSeconds(15))).Coordinate.Point.Position; return (p.Latitude, p.Longitude);
        }
        catch (Exception) { return null; } // Windows reports this in many ways: off, no permission, timed out
    }
}

public record Pad(string Name, string File, long When, string V, string Text);

/// <summary>The user's notes, each one a Markdown file in a folder of their own.</summary>
public static class Notepad
{
    public static readonly string Dir =
#if DEBUG
        Environment.GetEnvironmentVariable("WINII_NOTES") ??
#endif
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Winii Notes");

    static string Clean(string name) { var n = Regex.Replace(string.Concat(name.Select(c => Path.GetInvalidFileNameChars().Contains(c) || c < 32 ? ' ' : c)), " +", " ").Trim(' ', '.'); if (Regex.IsMatch(n, @"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", RegexOptions.IgnoreCase)) n = "_" + n; return n == "" ? "New note" : n[..Math.Min(80, n.Length)].Trim(); }
    static string Free(string name) { var file = Path.Combine(Dir, name + ".md"); for (var i = 2; File.Exists(file); i++) file = Path.Combine(Dir, $"{name} ({i}).md"); return file; }
    /// <summary>Only ever a note directly inside the notes folder.</summary>
    public static string? Find(string file) => file != "" && file == Path.GetFileName(file) && file.EndsWith(".md", StringComparison.OrdinalIgnoreCase) && Path.Combine(Dir, file) is var full && File.Exists(full) ? full : null;
    public static string Version(string full) => File.GetLastWriteTimeUtc(full).Ticks.ToString();
    public static string Read(string full) => File.ReadAllText(full).Replace("\r\n", "\n");

    public static List<Pad> List() => !Directory.Exists(Dir) ? new() : new DirectoryInfo(Dir).EnumerateFiles("*.md").OrderByDescending(f => f.LastWriteTimeUtc).Select(f =>
    {
        var start = ""; try { using var r = new StreamReader(f.FullName); var b = new char[4000]; start = new string(b, 0, r.ReadBlock(b)).Replace("\r\n", "\n"); } catch (IOException) { }
        return new Pad(Path.GetFileNameWithoutExtension(f.Name), f.Name, new DateTimeOffset(f.LastWriteTimeUtc).ToUnixTimeMilliseconds(), f.LastWriteTimeUtc.Ticks.ToString(), start);
    }).ToList();

    /// <summary>Saves a note and returns its file. If another program changed it since it was opened, this goes in a copy so neither is lost.</summary>
    public static string Write(string file, string version, string name, string text)
    {
        Directory.CreateDirectory(Dir); var full = Find(file); var lines = "\n";
        if (full == null) full = Free(Clean(name)); else { if (File.ReadAllText(full).Contains("\r\n")) lines = "\r\n"; if (version != Version(full)) full = Free(Path.GetFileNameWithoutExtension(full)); }
        var part = full + ".part"; File.WriteAllText(part, text.Replace("\n", lines), new UTF8Encoding(false)); File.Move(part, full, true); return full;
    }
    /// <summary>Ticks or clears one checkbox. False if that line isn't what it was, so nothing else gets changed by mistake.</summary>
    public static bool Tick(string full, int line, string was, bool on)
    {
        var text = File.ReadAllText(full); var lines = text.Split('\n'); if (line < 0 || line >= lines.Length || lines[line].TrimEnd('\r') != was) return false;
        var now = Regex.Replace(lines[line], @"^(\s*(?:[-*+]|\d+[.)]) \[)[ xX]\]", on ? "$1x]" : "$1 ]"); if (now == lines[line]) return true;
        lines[line] = now; var part = full + ".part"; File.WriteAllText(part, string.Join('\n', lines), new UTF8Encoding(false)); File.Move(part, full, true); return true;
    }
    public static string Rename(string full, string name)
    {
        var clean = Clean(name); var now = Path.GetFileNameWithoutExtension(full); if (clean == now) return full;
        var to = clean.Equals(now, StringComparison.OrdinalIgnoreCase) ? Path.Combine(Dir, clean + ".md") : Free(clean); File.Move(full, to); return to;
    }
    /// <summary>The words without the Markdown symbols, for a plain text file.</summary>
    public static string Plain(string text)
    {
        text = Regex.Replace(text, @"^(\s*)[-*+] \[ \] ", "$1☐ ", RegexOptions.Multiline); text = Regex.Replace(text, @"^(\s*)[-*+] \[[xX]\] ", "$1☑ ", RegexOptions.Multiline); text = Regex.Replace(text, @"^(\s*)[-*+] ", "$1• ", RegexOptions.Multiline); text = Regex.Replace(text, @"^#{1,6} ", "", RegexOptions.Multiline);
        text = Regex.Replace(text, @"(?<!\\)(\*\*|~~)(?=\S)(.+?)(?<=\S)\1", "$2"); text = Regex.Replace(text, @"(?<![\\*\w])\*(?=[^\s*])([^*\n]+)\*", "$1"); return Regex.Replace(text, @"\\([\\*_~#\-+.>])", "$1");
    }
}
