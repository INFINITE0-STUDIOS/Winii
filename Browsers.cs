using System.IO;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Winii;

public record Browser(string Id, string Name, string Exe);

/// <summary>The web browsers installed on this PC, from the list Windows keeps of them.</summary>
public static class Browsers
{
    public static List<Browser> All()
    {
        var found = new List<Browser>();
        foreach (var (hive, view) in new[] { (RegistryHive.CurrentUser, RegistryView.Default), (RegistryHive.LocalMachine, RegistryView.Registry64), (RegistryHive.LocalMachine, RegistryView.Registry32) })
        {
            using var root = RegistryKey.OpenBaseKey(hive, view); using var list = root.OpenSubKey(@"SOFTWARE\Clients\StartMenuInternet"); if (list == null) continue;
            foreach (var id in list.GetSubKeyNames())
            {
                if (id.Equals("IEXPLORE.EXE", StringComparison.OrdinalIgnoreCase)) continue; // retired; it only opens Edge
                using var one = list.OpenSubKey(id); using var run = one?.OpenSubKey(@"shell\open\command"); using var about = one?.OpenSubKey("Capabilities");
                var line = Environment.ExpandEnvironmentVariables(run?.GetValue(null)?.ToString() ?? ""); var exe = Regex.Match(line, "^\\s*\"([^\"]+)\"") is { Success: true } q ? q.Groups[1].Value : Regex.Match(line, @"^\s*(.+?\.exe)", RegexOptions.IgnoreCase).Groups[1].Value;
                if (!File.Exists(exe)) continue; var name = one!.GetValue(null)?.ToString() is { Length: > 0 } n && !n.StartsWith('@') ? n : about?.GetValue("ApplicationName")?.ToString() is { Length: > 0 } a && !a.StartsWith('@') ? a : OpenWindows.NameOf(exe);
                found.Add(new(id, name, exe));
            }
        }
        return found.DistinctBy(b => b.Exe.ToLowerInvariant()).OrderBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }
}
