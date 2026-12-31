using System.Diagnostics;
using Windows.Devices.Bluetooth;
using Windows.Devices.Enumeration;
using Windows.Devices.Radios;

namespace Winii;

/// <summary>Bluetooth devices: the paired ones, searching for new ones, pairing and removing, and the switch for Bluetooth itself.</summary>
public sealed class Bluetooth(Action<string, object?> tell)
{
    DeviceWatcher? _near; readonly Dictionary<string, DeviceInformation> _found = new(); TaskCompletionSource<string?>? _answer;
    const string Battery = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2", Box = "System.Devices.Aep.ContainerId";

    static async Task<Radio?> Switch() { try { return (await Radio.GetRadiosAsync()).FirstOrDefault(r => r.Kind == RadioKind.Bluetooth); } catch (System.Runtime.InteropServices.COMException) { return null; } }

    public async Task<object> State()
    {
        var radio = await Switch(); if (radio == null) return new { has = false }; var list = new List<(string Id, string Name, string Kind, bool On, int? Charge)>();
        if (radio.State == RadioState.On)
        {
            var charges = await Charges();
            foreach (var d in await DeviceInformation.FindAllAsync(BluetoothDevice.GetDeviceSelectorFromPairingState(true), new[] { Box }))
                try { using var b = await BluetoothDevice.FromIdAsync(d.Id); if (b != null) list.Add((d.Id, d.Name, Kind(b.ClassOfDevice.RawValue), b.ConnectionStatus == BluetoothConnectionStatus.Connected, Charge(d))); } catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or ArgumentException) { Debug.WriteLine(ex); }
            foreach (var d in await DeviceInformation.FindAllAsync(BluetoothLEDevice.GetDeviceSelectorFromPairingState(true), new[] { Box }))
                try { using var b = await BluetoothLEDevice.FromIdAsync(d.Id); if (b != null && list.All(x => x.Name != d.Name)) list.Add((d.Id, d.Name, Look(b.Appearance?.Category ?? 0), b.ConnectionStatus == BluetoothConnectionStatus.Connected, Charge(d))); } catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or ArgumentException) { Debug.WriteLine(ex); }
            int? Charge(DeviceInformation d) => d.Properties.TryGetValue(Box, out var box) && box is Guid g && charges.TryGetValue(g, out var c) ? c : null;
        }
        return new { has = true, on = radio.State == RadioState.On, devices = list.OrderByDescending(d => d.On).ThenBy(d => d.Name).Select(d => new { id = d.Id, name = d.Name, kind = d.Kind, on = d.On, charge = d.Charge }), searching = _near != null, found = Found() };
    }

    /// <summary>Battery levels, for devices that share theirs with Windows, by the box each device belongs to.</summary>
    static async Task<Dictionary<Guid, int>> Charges()
    {
        var all = new Dictionary<Guid, int>();
        try { foreach (var d in await DeviceInformation.FindAllAsync("System.Devices.DevObjectType:=5", new[] { Battery, "System.Devices.ContainerId" }, DeviceInformationKind.Device)) if (d.Properties.TryGetValue(Battery, out var c) && c is byte percent && d.Properties.TryGetValue("System.Devices.ContainerId", out var box) && box is Guid g) all[g] = percent; }
        catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or ArgumentException) { Debug.WriteLine(ex); }
        return all;
    }

    static string Kind(uint raw) => ((raw >> 8) & 31) switch { 1 => "Computer", 2 => "Phone", 4 => "Audio", 5 => ((raw >> 2) & 15) is 1 or 2 ? "Controller" : ((raw >> 6) & 3) switch { 1 or 3 => "Keyboard", 2 => "Mouse", _ => "Accessory" }, 7 => "Wearable", _ => "Device" };
    static string Look(ushort c) => c switch { 1 => "Phone", 2 => "Computer", 3 or 13 => "Wearable", 15 => "Accessory", 33 or 34 or 37 => "Audio", _ => "Device" };
    object Found() { lock (_found) return _found.Values.Where(d => d.Name.Trim() != "").DistinctBy(d => d.Name).Select(d => new { id = d.Id, name = d.Name }).ToList(); }

    public async Task Turn(bool on)
    {
        if (await Switch() is not { } radio) return; if (!on) Stop();
        if (await Radio.RequestAccessAsync() != RadioAccessStatus.Allowed || await radio.SetStateAsync(on ? RadioState.On : RadioState.Off) != RadioAccessStatus.Allowed) throw new ArtSiteException("Windows didn't let Winii change that. Try it in Windows settings");
    }

    public void Search()
    {
        Stop(); lock (_found) _found.Clear();
        _near = DeviceInformation.CreateWatcher("(System.Devices.Aep.ProtocolId:=\"{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}\" OR System.Devices.Aep.ProtocolId:=\"{bb7bb05e-5972-42b5-94fc-76eaa7084d49}\") AND System.Devices.Aep.CanPair:=System.StructuredQueryType.Boolean#True AND System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#False", null, DeviceInformationKind.AssociationEndpoint);
        void Changed() => tell("found", Found()); _near.Added += (_, d) => { lock (_found) _found[d.Id] = d; Changed(); }; _near.Updated += (_, d) => { lock (_found) if (_found.TryGetValue(d.Id, out var x)) x.Update(d); }; _near.Removed += (_, d) => { lock (_found) _found.Remove(d.Id); Changed(); }; _near.Start();
    }
    public void Stop() { try { _near?.Stop(); } catch (InvalidOperationException) { } _near = null; }

    public void Answer(string? a) => _answer?.TrySetResult(a);

    /// <summary>Pairs, asking the user about codes when the device wants that. Returns what went wrong, or null.</summary>
    public async Task<string?> Pair(string id)
    {
        DeviceInformation? d; lock (_found) _found.TryGetValue(id, out d); if (d == null) return "That device isn't nearby anymore"; var how = d.Pairing.Custom;
        async void Ask(DeviceInformationCustomPairing _, DevicePairingRequestedEventArgs e)
        {
            var wait = e.GetDeferral();
            try
            {
                if (e.PairingKind == DevicePairingKinds.ConfirmOnly) { e.Accept(); return; } if (e.PairingKind == DevicePairingKinds.DisplayPin) { tell("code", new { ask = "show", pin = e.Pin }); e.Accept(); return; }
                _answer = new(TaskCreationOptions.RunContinuationsAsynchronously); tell("code", new { ask = e.PairingKind == DevicePairingKinds.ConfirmPinMatch ? "match" : "type", pin = e.Pin }); var a = await Task.WhenAny(_answer.Task, Task.Delay(45000)) == _answer.Task ? _answer.Task.Result : null; if (a != null) { if (e.PairingKind == DevicePairingKinds.ProvidePin) e.Accept(a); else e.Accept(); }
            }
            catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or InvalidOperationException or ArgumentException) { Debug.WriteLine(ex); } // the device gave up first
            finally { wait.Complete(); }
        }
        how.PairingRequested += Ask;
        try
        {
            var r = await how.PairAsync(DevicePairingKinds.ConfirmOnly | DevicePairingKinds.DisplayPin | DevicePairingKinds.ConfirmPinMatch | DevicePairingKinds.ProvidePin, DevicePairingProtectionLevel.Default);
            if (r.Status is DevicePairingResultStatus.Paired or DevicePairingResultStatus.AlreadyPaired) { lock (_found) _found.Remove(id); return null; }
            return r.Status switch { DevicePairingResultStatus.PairingCanceled or DevicePairingResultStatus.RejectedByHandler => "Pairing was canceled", DevicePairingResultStatus.AuthenticationTimeout or DevicePairingResultStatus.ConnectionRejected => "The device didn't answer. Make sure it's in pairing mode", _ => "It couldn't be paired. Make sure it's in pairing mode and close by" };
        }
        finally { how.PairingRequested -= Ask; }
    }

    public static async Task<bool> Remove(string id) { var d = await DeviceInformation.CreateFromIdAsync(id); return (await d.Pairing.UnpairAsync()).Status is DeviceUnpairingResultStatus.Unpaired or DeviceUnpairingResultStatus.AlreadyUnpaired; }
}
