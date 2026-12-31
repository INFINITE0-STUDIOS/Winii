using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Winii;

/// <summary>Finds Wii Remotes paired with this PC. They don't count as game controllers to Windows, so nothing else in Winii sees them.</summary>
public static class WiiRemotes
{
    [StructLayout(LayoutKind.Sequential)] struct Face { public int Size; public Guid Class; public int Flags; public IntPtr Extra; }
    [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid g);
    [DllImport("hid.dll", CharSet = CharSet.Unicode)] static extern bool HidD_GetProductString(SafeFileHandle h, char[] text, int bytes);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode)] static extern IntPtr SetupDiGetClassDevs(ref Guid g, string? e, IntPtr w, int flags);
    [DllImport("setupapi.dll")] static extern bool SetupDiEnumDeviceInterfaces(IntPtr set, IntPtr info, ref Guid g, int i, ref Face f);
    [DllImport("setupapi.dll", CharSet = CharSet.Unicode)] static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr set, ref Face f, IntPtr detail, int size, out int need, IntPtr info);
    [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr t);

    /// <summary>Where each one is. Only looks, so it doesn't disturb a game or emulator that's using it.</summary>
    public static List<string> Paths()
    {
        var all = new List<string>(); HidD_GetHidGuid(out var hid); var set = SetupDiGetClassDevs(ref hid, null, IntPtr.Zero, 0x12); if (set == new IntPtr(-1)) return all;
        try
        {
            var f = new Face { Size = Marshal.SizeOf<Face>() };
            for (var i = 0; SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref hid, i, ref f); i++)
            {
                SetupDiGetDeviceInterfaceDetail(set, ref f, IntPtr.Zero, 0, out var need, IntPtr.Zero); if (need <= 0) continue; var mem = Marshal.AllocHGlobal(need);
                try { Marshal.WriteInt32(mem, IntPtr.Size == 8 ? 8 : 6); if (SetupDiGetDeviceInterfaceDetail(set, ref f, mem, need, out _, IntPtr.Zero) && Marshal.PtrToStringUni(mem + 4) is { } path && System.Text.RegularExpressions.Regex.IsMatch(path, @"vid[_&](0002|02)?057e.{1,5}pid[_&](0306|0330)", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) all.Add(path); }
                finally { Marshal.FreeHGlobal(mem); }
            }
        }
        finally { SetupDiDestroyDeviceInfoList(set); }
        return all;
    }

    /// <summary>Hears from one until told to stop: its battery from 0 (nearly empty) to 3 (full), and which buttons are down.</summary>
    public static async Task Listen(string path, Action<string> named, Action<int> battery, Action<int> buttons, CancellationToken stop)
    {
        try
        {
            using var h = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero); if (h.IsInvalid) return;
            var text = new char[126]; if (HidD_GetProductString(h, text, 252)) named(new string(text).TrimEnd('\0'));
            using var s = new FileStream(h, FileAccess.ReadWrite, 1, true); async Task Say(params byte[] b) { var r = new byte[22]; b.CopyTo(r, 0); await s.WriteAsync(r, stop); }
            await Say(0x12, 0, 0x30); await Say(0x15, 0); var got = new byte[22]; var last = -1;
            while (!stop.IsCancellationRequested)
            {
                if (await s.ReadAsync(got, stop) < 3) return; var down = (got[1] | got[2] << 8) & 0x9F1F;
                if (got[0] == 0x20) { battery(got[6] switch { < 20 => 0, < 60 => 1, < 130 => 2, _ => 3 }); await Say(0x12, 0, 0x30); } // it stops sending buttons after saying this
                if (down != last && got[0] is 0x20 or >= 0x30 and < 0x38) buttons(last = down);
            }
        }
        catch (Exception ex) when (ex is IOException or OperationCanceledException or UnauthorizedAccessException or ArgumentException) { }
    }
}
