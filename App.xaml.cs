using System.Windows;

namespace Winii;

public partial class App : Application
{
    Mutex? _single;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
#if DEBUG
        const string name = "Winii.SingleInstance.Debug"; // a test build can run beside the real one
#else
        const string name = "Winii.SingleInstance";
#endif
        _single = new Mutex(true, name, out var first);
        for (var i = 0; !first && e.Args.Contains("--again") && i < 100; i++) { _single.Dispose(); Thread.Sleep(200); _single = new Mutex(true, name, out first); } // Winii is starting over and the old one is still closing
        if (!first) { Shutdown(); return; }
        new MainWindow().Show();
    }
}
