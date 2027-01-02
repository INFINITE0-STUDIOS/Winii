using System.Text.Json.Nodes;
using System.Windows.Threading;

namespace Winii;

// The volume and light bars, light levels and night light
public partial class MainWindow
{
    LevelBar? _bar; bool _volumeKeys; DispatcherTimer? _nightly; readonly Dictionary<string, Shade> _shades = new(); readonly Dictionary<string, int> _toLight = new(); bool _lighting, _watchingLight;
    bool Bars => _store.Settings["bars"]?.GetValue<bool>() != false;

    /// <summary>While Winii is open the volume keys come here, so Windows' own bar doesn't show. With Ctrl, Shift or Alt held too, since games use those.</summary>
    void VolumeKeys()
    {
        if (Aside || _volumeKeys == Bars) return; var me = new System.Windows.Interop.WindowInteropHelper(this).Handle; _volumeKeys = Bars;
        for (var with = 0; with < 8; with++) for (var k = 0; k < 3; k++) if (_volumeKeys) Gallery.RegisterHotKey(me, 200 + with * 3 + k, (uint)with | (k == 0 ? 0x4000u : 0), (uint)(0xAD + k)); else Gallery.UnregisterHotKey(me, 200 + with * 3 + k);
    }
    void VolumePressed(int id) { if (AudioDevices.Press(((id - 200) % 3) switch { 0 => 0, 1 => -1, _ => 1 }) is { } v) (_bar ??= new()).Say(true, v.Level, v.Off); }

    void LightStart()
    {
        if (_nightly != null) return; VolumeKeys(); _nightly = new() { Interval = TimeSpan.FromSeconds(30) }; _nightly.Tick += (_, _) => Nightly(); _nightly.Start(); Nightly();
        if (_store.Settings["shades"] is JsonObject was) foreach (var (id, v) in was) Light.Shades[id] = v!.GetValue<int>(); Shadow();
        if (!_watchingLight) { _watchingLight = true; Light.Watch(level => Dispatcher.InvokeAsync(() => { if (Bars) (_bar ??= new()).Say(false, level / 100.0); })); }
    }

    /// <summary>Puts a shade over each display that needs one.</summary>
    void Shadow()
    {
        foreach (var (id, level) in Light.Shades)
        {
            if (level >= 100 || Light.Place(id) is not { } box) { if (_shades.Remove(id, out var old)) old.Close(); continue; }
            if (!_shades.TryGetValue(id, out var s)) _shades[id] = s = new Shade(); s.Set(box, level);
        }
    }

    async Task SetLight(string id, int level)
    {
        _toLight[id] = level; if (_lighting) return; _lighting = true; // a slider moves faster than a display answers, so only the newest counts
        try { while (_toLight.Count > 0) { var (at, to) = _toLight.First(); _toLight.Remove(at); var shaded = await Task.Run(() => Light.Set(at, to)); Shadow(); if (shaded) await SendLight(); } }
        finally { _lighting = false; }
        var keep = new JsonObject(); foreach (var (k, v) in Light.Shades) if (v < 100) keep[k] = v; if ((_store.Settings["shades"]?.ToJsonString() ?? "{}") != keep.ToJsonString()) { _store.Settings["shades"] = keep; _store.Save(); }
    }

    (int From, int To) NightHours => (_store.Settings["nightFrom"]?.GetValue<int>() ?? 21, _store.Settings["nightTo"]?.GetValue<int>() ?? 7);
    bool IsNight { get { var (from, to) = NightHours; var h = DateTime.Now.Hour; return from < to ? h >= from && h < to : h >= from || h < to; } }
    /// <summary>Switches only when night starts or ends, so turning it on or off by hand lasts until then.</summary>
    void Nightly()
    {
        if (_store.Settings["nightAuto"]?.GetValue<bool>() != true) return; var now = IsNight; if (_store.Settings["nightWas"]?.GetValue<bool>() == now) return;
        if (!Light.SetNight(now)) return; _store.Settings["nightWas"] = now; _store.Save(); _ = SendLight();
    }

    async Task SendLight() { var (from, to) = NightHours; var (screens, night) = await Task.Run(() => (Light.All(), Light.Night())); Send(new { type = "light", screens, night, auto = _store.Settings["nightAuto"]?.GetValue<bool>() == true, from, to }); }

    async Task DoLight(string op, JsonNode m)
    {
        switch (op)
        {
            case "set": await SetLight(m["id"]!.ToString(), (int)m["level"]!.GetValue<double>()); return;
            case "night": Light.SetNight(m["on"]!.GetValue<bool>()); await Task.Delay(150); break;
            case "auto":
                var already = _store.Settings["nightAuto"]?.GetValue<bool>() == true; _store.Settings["nightAuto"] = m["on"]!.GetValue<bool>(); _store.Settings["nightFrom"] = m["from"]!.GetValue<int>(); _store.Settings["nightTo"] = m["to"]!.GetValue<int>();
                if (!already) _store.Settings["nightWas"] = IsNight && Light.Night() != true ? null : IsNight; _store.Save(); Nightly(); break; // turned on right away if it's night already
            case "windows": Practice(() => Open("ms-settings:nightlight")); return;
        }
        await SendLight();
    }
    void LightEnd() { _nightly?.Stop(); _bar?.Close(); _card?.Close(); foreach (var s in _shades.Values) s.Close(); _shades.Clear(); }
}
