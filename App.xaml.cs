using System.IO;
using System.Windows;

namespace Winii;

public partial class App : Application
{
    Mutex? _single;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
#if DEBUG
        var name = "Winii.SingleInstance.Debug" + Environment.GetEnvironmentVariable("WINII_ONE"); // a test build can run beside the real one, and beside others
#else
        const string name = "Winii.SingleInstance";
#endif
        _single = new Mutex(true, name, out var first);
        for (var i = 0; !first && e.Args.Contains("--again") && i < 100; i++) { _single.Dispose(); Thread.Sleep(200); _single = new Mutex(true, name, out first); } // Winii is starting over and the old one is still closing
        if (!first) { Shutdown(); return; }
        new MainWindow().Show();
        // Something going wrong in the background mustn't close Winii. It's written down instead
        DispatcherUnhandledException += (_, x) => { Note(x.Exception); x.Handled = true; };
        AppDomain.CurrentDomain.UnhandledException += (_, x) => Note(x.ExceptionObject);
    }

    public static void Note(object what)
    {
        try { var file = Path.Combine(Store.Dir, "errors.txt"); if (File.Exists(file) && new FileInfo(file).Length > 200_000) File.Move(file, Path.Combine(Store.Dir, "errors.old.txt"), true); File.AppendAllText(file, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {what}\n\n"); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }
}
