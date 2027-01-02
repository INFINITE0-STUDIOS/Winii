<p align="center"><img src="docs/logo.svg" alt="Winii" width="360"></p>

<p align="center">A bright, bubbly home for every game and app on your Windows PC, with little critters that hang out while you pick something to play.</p>

![Winii's home screen](docs/home.jpg)

The games in these pictures are made up.

## Download

Get it from the [**Releases** page](https://github.com/INFINITE0-STUDIOS/Winii/releases/latest):

- **Winii-Setup.exe** installs Winii with a Start menu shortcut and an uninstaller.
- **Winii.zip** needs no installing. Unzip it anywhere you can save files (not Program Files) and open `Winii.exe`.

You need 64-bit Windows 10 (version 2004 or newer) or Windows 11. Winii also uses Microsoft Edge WebView2, which Windows 11 already has. If Winii says it's missing, [get it from Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/).

Winii isn't code signed, so Windows may show a "Windows protected your PC" message the first time.

## Features

**Your library**
- Finds games from Steam, Epic Games, GOG and Xbox by itself, along with your other PC apps
- Emulators and their games, sorted by console
- Groups, folders, favorites, search and drag to rearrange
- Box art, banners and logos from SteamGridDB, or your own pictures
- Play time, RetroAchievements and a "What should I play?" picker
- Widgets for pictures, notes, music, weather, your calendar and more

**Playing**
- Works with a controller, mouse, keyboard or touch
- Shows which controllers are connected, with their batteries
- A menu over your running game, and screenshots with <kbd>Alt</kbd> + <kbd>`</kbd>
- Hold <kbd>Alt</kbd> + <kbd>`</kbd> in a game to save its last 30 seconds as a video
- Volume and light bars that match your theme, a light level for each display, and night light that can turn on by itself
- Your internet and battery at a glance, with a battery page on laptops and handhelds
- A gallery for pictures and videos (MP4, MKV, AVI and more, played with VLC), with cropping, cutting, and captions made on your PC
- Backs up emulator saves after you play

**Shop and emulators**
- Browse the PC stores in one place
- Look up retro games, their emulators and fan-made PC versions. Winii doesn't offer game downloads for these
- Install emulators and PC versions from their official pages, and keep them updated

**Chatii**
- Chat with friends who also use Winii, one on one or in groups: messages, drawings, pictures, videos, view-once pictures, GIFs, voice messages and files up to 50 MB
- Reply, react, edit, delete, copy, pin and search messages
- Voice and video calls with screen sharing, and an overlay that shows who's talking while you play
- Post on your profile for your friends, with likes and comments
- Ask friends to play a game, or send a screenshot or achievement from the in-game menu
- Play retro games together over the internet through RetroArch, when you both have the same game
- Profile, banner and group pictures you can crop, including GIFs that play when you hover over them, and a status that shows what you're playing. Turn on Invisible to hide it
- Blocking and reporting. Reset your password with your recovery code, sign out your other devices, or delete your account at any time
- Discord and Steam Chat are behind the same taskbar icon

**Everything else**
- A plaza of critters, with a real day and night, the real moon phase and decorations for holidays and your birthday
- Themes you can make and share, your own music and a screensaver
- Calendar with holidays and reminders, weather, and notes
- Notifications that show over other apps, with Do not disturb
- Spotify player with lyrics, and Discord status, friends and calls
- File, browser, sound, Bluetooth, display and power controls, and a button for SignalRGB
- A second screen, if you have one
- Tells you when a new version of Winii is out, and installs it from Settings
- Transfer data: move everything to a new PC in one file

![The calendar](docs/calendar.jpg)

![Settings](docs/settings.jpg)

## How it works

Winii is a Windows program written in C# (.NET 8, WPF). What you see is a web page made with plain HTML, CSS and JavaScript, shown inside the program with WebView2. The two sides send each other messages:

1. **Finding games.** The C# side reads the files and settings that Steam, Epic, GOG, Xbox and Windows keep on your PC, and looks through your emulator game folders (`Scanner.cs`, `XboxGames.cs`, `PcApps.cs`).
2. **Showing them.** It sends the list to the page, which draws the grid, panels and plaza (`ui/app.js`, `ui/plaza.js`).
3. **Opening them.** When you choose a game, the page asks the C# side to start it. Winii then keeps track of play time and can back up saves (`PlayTimer.cs`, `Saves.cs`).
4. **Remembering.** Your settings and layout are saved in a `data` folder beside `Winii.exe`.

| Where | What |
| --- | --- |
| `MainWindow.xaml.cs` | The window, and every message between the two sides |
| `Store.cs` | Everything you change, and how it's saved |
| `Shop.cs`, `RetroShop.cs`, `Installs.cs`, `Updates.cs` | The shop, installing and updating |
| `Spotify.cs`, `DiscordLink.cs`, `DiscordFriends.cs` | Connected services |
| `Vlc.cs`, `MainWindow.Vlc.cs`, `ui/video.js` | The video player |
| `SelfUpdate.cs` | New versions of Winii, from this repo's releases |
| `Transfer.cs` | Moving to another PC |
| `Chatii.cs`, `MainWindow.Chatii.cs`, `ui/chatii.js`, `ui/posts.js`, `ui/calls.js` | Chatii: chat, posts, calls and playing together |
| `chatii/` | Chatii's server side: the database setup (`setup.sql`), the function for joining, and `update-1.1.1.sql` for a server that was set up with 1.1.0 |
| `ui/` | The whole interface |

### Updates

Winii checks this repo's latest release when it opens and every six hours after that. If it's newer, you get one notification, and **Settings > Updates** can install it. Winii compares the download with the SHA-256 that GitHub lists before running it.

### Your data

You don't need an account to use Winii. It goes online for things like art, stores, weather, updates and the services you connect. Keys and sign-ins are encrypted by Windows for your user account. Uninstalling leaves your `data` and `music` folders in place, so delete those yourself if you don't want them.

Clips are only kept in memory while you play a game you opened from Winii: the newest 30 seconds, and nothing is saved until you hold the shortcut. You can turn that off in settings, and your microphone is left out unless you turn it on. Captions are made on your PC with [Whisper](https://github.com/ggml-org/whisper.cpp), after a one-time 190 MB download from Hugging Face.

Chatii is optional and the only part with an account: a username and password, no email. Its server, hosted by [Supabase](https://supabase.com), keeps your profile, friends, groups, messages, drawings, and posts with their pictures, likes and comments. They aren't end-to-end encrypted. Only friends can see your posts. Pictures, videos, voice messages and files sent in a chat are deleted from it once everyone in the chat has received them, and reports include the last messages that person sent you and their newest posts and comments. Calls and games go straight between players' PCs, so the people you call or play with could see your IP address. While you're signed in, friends can see when you're online and which game you opened in Winii, unless you choose Invisible. Games you've hidden are never shown. Friends can also see when you've read their messages and when you're typing. You can turn off either one in your Chatii profile. Deleting your account removes your profile, friends, posts, likes and comments, while messages you sent stay in those chats as "Deleted user".

## Building it yourself

You need the [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0).

```powershell
dotnet build
```

To make the downloads, publish it, then build the installer with [Inno Setup 6](https://jrsoftware.org/isinfo.php):

```powershell
dotnet publish -c Release -r win-x64 --self-contained -p:DebugType=none -o release\Winii
```

```powershell
ISCC installer\Winii.iss
```

The version number is in `Winii.csproj`. For Winii to find an update, tag the release with that number (like `v1.1.0`) and attach `Winii-Setup.exe`.

Discord friends and calls need Discord's Social SDK, which has its own license and isn't in this repo. Get it from Discord's developer site and put `discord_partner_sdk.dll` in a folder named `native`. Everything else works without it.

## License

Winii is under the [GNU GPL v3](LICENSE). As an extra permission under section 7 of that license, you may combine Winii with Discord's Social SDK and Microsoft's WebView2 and share the result. Those parts keep their own licenses. Captions use whisper.cpp and Whisper.net, both under the [MIT license](THIRD-PARTY.txt). Videos play with LibVLC and LibVLCSharp, under the [LGPL 2.1 or later](THIRD-PARTY.txt).

Winii is a fan project. It isn't made by, or connected to, Nintendo, Valve, Epic Games, GOG, Microsoft, Spotify, Discord or any other company it works with.
