; Makes Winii-Setup.exe with Inno Setup. Build the files first: see "Building it yourself" in the README.
; Read from the program itself, so it's only written down in Winii.csproj
#ifndef Source
  #define Source "..\release\Winii"
#endif
#ifndef Name
  #define Name "Winii"
  #define Id "{{7C1B7E0E-5B0D-4E53-9C0E-2D7A4E9B6F31}"
  #define Mutex "Winii.SingleInstance"
#endif
#define Full GetVersionNumbersString(Source + "\Winii.exe")
#define Version Copy(Full, 1, RPos(".", Full) - 1)
[Setup]
AppId={#Id}
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name} {#Version}
; For one user, since Winii keeps its library beside the program and has to be able to write there
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\{#Name}
DisableProgramGroupPage=yes
LicenseFile=..\LICENSE
SetupIconFile=..\Winii.ico
UninstallDisplayIcon={app}\Winii.exe
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
AppMutex={#Mutex}
OutputDir=..\release
OutputBaseFilename={#Name}-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
[Tasks]
Name: desktopicon; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked
[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\Winii.exe"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\Winii.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\Winii.exe"; Description: "{cm:LaunchProgram,Winii}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Winii.exe"; Flags: nowait; Check: Updating
[Code]
// Winii updates itself by running this with /UPDATE and then closing, so wait for it, and open it again at the end
function Updating: Boolean;
var I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do if CompareText(ParamStr(I), '/UPDATE') = 0 then Result := True;
end;

function InitializeSetup: Boolean;
var I: Integer;
begin
  for I := 1 to 150 do if Updating and CheckForMutexes('{#Mutex}') then Sleep(200);
  Result := True;
end;

// Uninstalling leaves the user's library (the data and music folders), but not "Launch on startup" for a program that's gone
procedure CurUninstallStepChanged(Step: TUninstallStep);
var Was: String;
begin
  if (Step = usUninstall) and RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Winii', Was) and (Pos(Lowercase(ExpandConstant('{app}\')), Lowercase(Was)) > 0) then
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Winii');
end;
