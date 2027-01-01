using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using Windows.Devices.WiFi;
using Windows.Networking.Connectivity;
using Windows.Security.Credentials;

namespace Winii;

/// <summary>What the PC is connected to, Wi-Fi networks nearby, and a speed test. A Wi-Fi password goes straight to Windows and isn't kept.</summary>
public sealed class Network
{
    WiFiAdapter? _wifi; DateTime _looked; string? _blocked;
    static readonly HttpClient Web = new(new SocketsHttpHandler { AutomaticDecompression = DecompressionMethods.None }) { Timeout = TimeSpan.FromSeconds(40) };

    async Task<WiFiAdapter?> Adapter()
    {
        if (_wifi != null || DateTime.UtcNow - _looked < TimeSpan.FromSeconds(15)) return _wifi; _looked = DateTime.UtcNow; _blocked = null; // asked again later, in case it was allowed or plugged in since
        try { if (await WiFiAdapter.RequestAccessAsync() == WiFiAccessStatus.Allowed) _wifi = (await WiFiAdapter.FindAllAdaptersAsync()).FirstOrDefault(); else _blocked = "Windows isn't letting apps see Wi-Fi. Turn on location for desktop apps in Windows settings"; }
        catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { Debug.WriteLine(ex); }
        return _wifi;
    }

    public async Task<object> State(bool scan)
    {
        var now = NetworkInformation.GetInternetConnectionProfile(); var kind = now?.NetworkAdapter?.IanaInterfaceType; var wifi = await Adapter(); string? on = null; List<object> near = new();
        if (wifi != null)
        {
            if (scan) try { await wifi.ScanAsync(); _blocked = null; } catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { _blocked = "Windows isn't letting apps see Wi-Fi. Turn on location for desktop apps in Windows settings"; }
            try { var mine = await wifi.NetworkAdapter.GetConnectedProfileAsync(); if (mine?.IsWlanConnectionProfile == true) on = mine.WlanConnectionProfileDetails.GetConnectedSsid(); } catch (System.Runtime.InteropServices.COMException) { }
            near = wifi.NetworkReport.AvailableNetworks.Where(n => n.Ssid != "").GroupBy(n => n.Ssid).Select(g => g.MaxBy(n => n.NetworkRssiInDecibelMilliwatts)!).OrderByDescending(n => n.Ssid == on).ThenByDescending(n => n.NetworkRssiInDecibelMilliwatts).Take(30).Select(n => (object)new { name = n.Ssid, bars = (int)n.SignalBars, locked = Locked(n), on = n.Ssid == on }).ToList();
        }
        return new
        {
            online = now?.GetNetworkConnectivityLevel() == NetworkConnectivityLevel.InternetAccess, by = kind == 71 ? "wifi" : kind == 6 ? "wired" : now == null ? null : "other", name = now?.ProfileName,
            wired = NetworkInformation.GetConnectionProfiles().Any(p => p.NetworkAdapter?.IanaInterfaceType == 6 && p.GetNetworkConnectivityLevel() != NetworkConnectivityLevel.None), hasWifi = wifi != null, on, near, blocked = _blocked
        };
    }

    /// <summary>Just Wi-Fi or Ethernet, and whether the internet works. It doesn't look for networks, so Windows has nothing to ask about.</summary>
    public static (string? By, bool Online) Link()
    {
        try
        {
            static string? Kind(ConnectionProfile? p) => p?.NetworkAdapter?.IanaInterfaceType switch { 6 => "wired", 71 => "wifi", _ => null };
            var now = NetworkInformation.GetInternetConnectionProfile(); var by = Kind(now);
            if (by == null) { var all = NetworkInformation.GetConnectionProfiles().Where(p => p.GetNetworkConnectivityLevel() != NetworkConnectivityLevel.None).Select(Kind).ToList(); by = all.Contains("wired") ? "wired" : all.Contains("wifi") ? "wifi" : now == null ? null : "other"; } // a VPN runs over one of them
            return (by, now?.GetNetworkConnectivityLevel() == NetworkConnectivityLevel.InternetAccess);
        }
        catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or UnauthorizedAccessException) { Debug.WriteLine(ex); return ("other", true); }
    }

    public async Task<bool> HasWifi() => await Adapter() != null;
    static bool Locked(WiFiAvailableNetwork n) => n.SecuritySettings.NetworkAuthenticationType is not (NetworkAuthenticationType.Open80211 or NetworkAuthenticationType.None);

    /// <summary>"ok", "password" when one is needed or was wrong, or what went wrong.</summary>
    public async Task<string> Join(string name, string? password)
    {
        if (await Adapter() is not { } wifi || wifi.NetworkReport.AvailableNetworks.Where(n => n.Ssid == name).MaxBy(n => n.NetworkRssiInDecibelMilliwatts) is not { } net) return "That network isn't in range anymore";
        var r = string.IsNullOrEmpty(password) ? await wifi.ConnectAsync(net, WiFiReconnectionKind.Automatic) : await wifi.ConnectAsync(net, WiFiReconnectionKind.Automatic, new PasswordCredential { Password = password });
        return r.ConnectionStatus switch { WiFiConnectionStatus.Success => "ok", WiFiConnectionStatus.InvalidCredential => "password", WiFiConnectionStatus.UnspecifiedFailure when Locked(net) && string.IsNullOrEmpty(password) => "password", WiFiConnectionStatus.Timeout => "It took too long to connect. Try again", WiFiConnectionStatus.NetworkNotAvailable => "That network isn't in range anymore", _ => "Windows couldn't connect to it" };
    }

    public async Task Leave() => (await Adapter())?.Disconnect();

    /// <summary>Measures the real internet speed with Cloudflare's public speed test: a few seconds down, then a few up.</summary>
    public async Task SpeedTest(Action<string, double> tell, CancellationToken stop)
    {
        const string site = "https://speed.cloudflare.com"; var times = new List<double>();
        for (var i = 0; i < 6; i++) { var w = Stopwatch.StartNew(); using var r = await Web.GetAsync(site + "/__down?bytes=0", stop); times.Add(w.Elapsed.TotalMilliseconds); }
        tell("ping", times.Skip(1).Min()); tell("down", await Measure(false, 6, 500_000_000, x => tell("down", x), stop)); tell("up", await Measure(true, 5, 250_000_000, x => tell("up", x), stop));

        static async Task<double> Measure(bool up, double seconds, long most, Action<double> tell, CancellationToken stop)
        {
            long total = 0, warm = 0; var watch = Stopwatch.StartNew(); double warmAt = 0, best = 0; using var end = CancellationTokenSource.CreateLinkedTokenSource(stop); end.CancelAfter(TimeSpan.FromSeconds(seconds));
            var lines = Enumerable.Range(0, 5).Select(_ => Task.Run(async () =>
            {
                var part = new byte[81920];
                try
                {
                    while (!end.IsCancellationRequested && Interlocked.Read(ref total) < most)
                        if (up) { using var r = await Web.PostAsync(site + "/__up", new Pouring(4_000_000, n => Interlocked.Add(ref total, n)), end.Token); r.EnsureSuccessStatusCode(); }
                        else { using var r = await Web.GetAsync(site + "/__down?bytes=25000000", HttpCompletionOption.ResponseHeadersRead, end.Token); r.EnsureSuccessStatusCode(); await using var s = await r.Content.ReadAsStreamAsync(end.Token); int n; while ((n = await s.ReadAsync(part, end.Token)) > 0) Interlocked.Add(ref total, n); }
                }
                catch (Exception ex) when (end.IsCancellationRequested && ex is OperationCanceledException or IOException or HttpRequestException && end.IsCancellationRequested) { }
            })).ToArray(); var all = Task.WhenAll(lines);
            while (await Task.WhenAny(all, Task.Delay(250, CancellationToken.None)) != all)
            {
                var t = watch.Elapsed.TotalSeconds; var got = Interlocked.Read(ref total); if (t > 1.2 && warmAt == 0) { warmAt = t; warm = got; continue; } // the first moment is still getting up to speed
                if (warmAt > 0 && t - warmAt > .4) tell(best = (got - warm) * 8 / (t - warmAt) / 1e6);
            }
            await all; stop.ThrowIfCancellationRequested(); return best > 0 ? best : total * 8 / Math.Max(.1, watch.Elapsed.TotalSeconds) / 1e6;
        }
    }

    sealed class Pouring(int size, Action<int> sent) : HttpContent
    {
        static readonly byte[] Junk = new byte[65536]; static Pouring() => Random.Shared.NextBytes(Junk);
        protected override Task SerializeToStreamAsync(Stream s, TransportContext? c) => SerializeToStreamAsync(s, c, default);
        protected override async Task SerializeToStreamAsync(Stream s, TransportContext? c, CancellationToken stop) { for (var left = size; left > 0;) { var n = Math.Min(left, Junk.Length); await s.WriteAsync(Junk.AsMemory(0, n), stop); left -= n; sent(n); } }
        protected override bool TryComputeLength(out long length) { length = size; return true; }
    }
}
