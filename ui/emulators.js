// Every console emulator Winii knows how to start. These are starting points: each field can still be edited.
// Consoles: [name, file types, other names to search by, core in RetroArch, name in ares, module in Mednafen, works in Mesen, options in MAME]
const CONSOLES = [
  ['3DO', 'cue chd iso', 'panasonic', 'opera'],
  ['Amiga CD32', 'cue chd iso ccd', 'commodore', 'puae'],
  ['Amiga CDTV', 'cue chd iso ccd', 'commodore', 'puae'],
  ['Arcadia 2001', 'bin zip 7z', 'emerson', 'amiarcadia', , , , 'arcadia -cart {rom}'],
  ['Astrocade', 'zip 7z', 'bally', , , , , 'astrocde -cart {name}'],
  ['Atari 2600', 'a26 bin zip 7z', 'vcs', 'stella', 'Atari 2600'],
  ['Atari 5200', 'a52 bin zip 7z', '', 'a5200'],
  ['Atari 7800', 'a78 bin zip 7z', '', 'prosystem', , , , 'a7800 -cart {rom}'],
  ['Atari Jaguar', 'j64 jag zip 7z', '', 'virtualjaguar', , , , 'jaguar -cart {rom}'],
  ['Atari Lynx', 'lnx zip 7z', '', 'handy', , 'lynx'],
  ['Channel F', 'chf bin zip 7z', 'fairchild', 'freechaf', , , , 'channelf -cart {rom}'],
  ['ColecoVision', 'col zip 7z', 'coleco', 'gearcoleco', 'ColecoVision', , 1],
  ['CreatiVision', 'bin rom zip 7z', 'vtech', 'jollycv', , , , 'crvision -cart {rom}'],
  ['Dreamcast', 'gdi cdi chd cue m3u', 'sega dc', 'flycast'],
  ['Famicom Disk System', 'fds zip 7z', 'nintendo', 'nestopia', 'Famicom Disk System', 'nes', 1],
  ['Gamate', 'bin zip 7z', 'bit corporation', , , , , 'gamate -cart {rom}'],
  ['Game & Watch', 'mgw zip 7z', 'nintendo game and watch', 'gw'],
  ['Game Boy', 'gb zip 7z', 'nintendo gb dmg', 'gambatte', 'Game Boy', 'gb', 1],
  ['Game Boy Advance', 'gba zip 7z', 'nintendo', 'mgba', 'Game Boy Advance', 'gba', 1],
  ['Game Boy Color', 'gbc zip 7z', 'nintendo', 'gambatte', 'Game Boy Color', 'gb', 1],
  ['Game Gear', 'gg zip 7z', 'sega', 'genesis_plus_gx', 'Game Gear', 'gg', 1],
  ['Game Master', 'bin zip 7z', 'hartung', , , , , 'gmaster -cart {rom}'],
  ['Game.com', 'tgc zip 7z', 'tiger gamecom', , , , , 'gamecom -cartridge1 {rom}'],
  ['GameCube', 'iso rvz gcm ciso gcz', 'nintendo gc ngc', 'dolphin'],
  ['GX4000', 'cpr zip 7z', 'amstrad', 'cap32', , , , 'gx4000 -cart {rom}'],
  ['Intellivision', 'int bin rom zip 7z', 'mattel', 'freeintv', , , , 'intv -cart {rom}'],
  ['Mega Duck', 'bin zip 7z', 'creatronic cougar boy', 'sameduck', , , , 'megaduck -cart {rom}'],
  ['Neo Geo', 'zip 7z neo', 'snk aes mvs', 'fbneo', , , , '{name}'],
  ['Neo Geo CD', 'cue chd', 'snk', 'neocd', , , , 'neocdz -cdrm {rom}'],
  ['Neo Geo Pocket', 'ngp zip 7z', 'snk', 'mednafen_ngp', 'Neo Geo Pocket', 'ngp'],
  ['Neo Geo Pocket Color', 'ngc ngpc zip 7z', 'snk', 'mednafen_ngp', 'Neo Geo Pocket Color', 'ngp'],
  ['NES', 'nes unf unif zip 7z', 'nintendo entertainment system famicom', 'mesen', 'Famicom', 'nes', 1],
  ['Nintendo 3DS', '3ds cci cxi 3dsx', '2ds', 'azahar'],
  ['Nintendo 64', 'n64 z64 v64 zip 7z', 'n64', 'mupen64plus_next', 'Nintendo 64'],
  ['Nintendo 64DD', 'ndd zip 7z', 'n64dd', 'parallel_n64', 'Nintendo 64DD'],
  ['Nintendo DS', 'nds dsi zip 7z', 'nds', 'melondsds'],
  ['Odyssey 2', 'bin zip 7z', 'magnavox', 'o2em', , , , 'odyssey2 -cart {rom}'],
  ['PC-FX', 'cue chd ccd m3u', 'nec', 'mednafen_pcfx', , 'pcfx'],
  ['Philips CD-i', 'chd cue iso', 'cdi', 'same_cdi', , , , 'cdimono1 -cdrom {rom}'],
  ['PlayStation', 'chd cue pbp m3u iso', 'sony ps1 psx psone', 'mednafen_psx_hw', 'PlayStation', 'psx'],
  ['PlayStation 2', 'iso chd cso gz', 'sony ps2', 'pcsx2'],
  ['Pokémon Mini', 'min zip 7z', 'nintendo pokemon', 'pokemini'],
  ['PSP', 'iso cso chd pbp', 'sony playstation portable', 'ppsspp'],
  ['PV-1000', 'bin zip 7z', 'casio', , , , , 'pv1000 -cart {rom}'],
  ['Satellaview', 'bs sfc smc zip 7z', 'nintendo bs-x', 'snes9x', 'Super Famicom', , 1],
  ['Sega 32X', '32x zip 7z', '', 'picodrive', 'Mega 32X'],
  ['Sega CD', 'cue chd iso m3u', 'mega cd', 'genesis_plus_gx', 'Mega CD'],
  ['Sega Genesis', 'md gen smd bin zip 7z', 'mega drive', 'genesis_plus_gx', 'Mega Drive', 'md'],
  ['Sega Master System', 'sms zip 7z', 'mark iii', 'genesis_plus_gx', 'Master System', 'sms', 1],
  ['Sega Saturn', 'cue chd ccd m3u iso', '', 'mednafen_saturn', , 'ss'],
  ['SG-1000', 'sg zip 7z', 'sega', 'genesis_plus_gx', 'SG-1000', , 1],
  ['SuFami Turbo', 'st zip 7z', 'bandai', 'snes9x', 'Super Famicom'],
  ["Super A'Can", 'bin zip 7z', 'funtech acan', , , , , 'supracan -cart {rom}'],
  ['Super Cassette Vision', 'bin 0 zip 7z', 'epoch', , , , , 'scv -cart {rom}'],
  ['Super Nintendo', 'sfc smc zip 7z', 'snes super famicom', 'snes9x', 'Super Famicom', 'snes', 1],
  ['SuperGrafx', 'sgx zip 7z', 'nec pc engine', 'mednafen_supergrafx', 'SuperGrafx', 'pce', 1],
  ['Supervision', 'sv bin zip 7z', 'watara', 'potator', , , , 'svision -cart {rom}'],
  ['TurboGrafx-16', 'pce zip 7z', 'nec pc engine tg16', 'mednafen_pce', 'PC Engine', 'pce', 1],
  ['TurboGrafx-CD', 'cue chd ccd m3u', 'nec pc engine cd', 'mednafen_pce', 'PC Engine CD', 'pce', 1],
  ['V.Smile', 'bin zip 7z', 'vtech vsmile', , , , , 'vsmile -cart {rom}'],
  ['Vectrex', 'vec bin zip 7z', 'gce', 'vecx', , , , 'vectrex -cart {rom}'],
  ['Videopac', 'bin zip 7z', 'philips g7000', 'o2em', , , , 'videopac -cart {rom}'],
  ['Virtual Boy', 'vb vboy zip 7z', 'nintendo', 'mednafen_vb', , 'vb'],
  ['Wii', 'iso rvz wbfs ciso gcz wad', 'nintendo', 'dolphin'],
  ['Wii U', 'wua wud wux rpx wuhb', 'nintendo'],
  ['WonderSwan', 'ws zip 7z', 'bandai', 'mednafen_wswan', 'WonderSwan', 'wswan', 1],
  ['WonderSwan Color', 'wsc zip 7z', 'bandai', 'mednafen_wswan', 'WonderSwan Color', 'wswan', 1],
  ['Nintendo Switch', 'nsp xci nca nro', ''],
  ['PlayStation 3', 'eboot.bin iso', 'sony ps3'],
  ['PlayStation 4', 'eboot.bin', 'sony ps4'],
  ['Nintendo Switch 2', 'nsp xci nca nro', 'switch2 ns2'],
  ['PlayStation 5', 'eboot.bin', 'sony ps5'],
  ['PlayStation Vita', 'eboot.bin', 'sony ps vita psvita'],
  ['Xbox', 'iso xiso', 'microsoft original'],
  ['Xbox 360', 'iso xex zar', 'microsoft x360'],
  ['Arcade', 'zip 7z', 'coin-op'],
];
// Emulators for one or a few consoles: [emulator, options, consoles, file types if they differ]
const EMULATORS = [
  ['Altirra', '{rom}', ['Atari 5200']], ['Amiberry', '--model CD32 --autoload {rom}', ['Amiga CD32']], ['Amiberry', '--model CDTV --autoload {rom}', ['Amiga CDTV']],
  ['Azahar', '{rom}', ['Nintendo 3DS']], ['AzaharPlus', '{rom}', ['Nintendo 3DS']], ['BGB', '{rom}', ['Game Boy', 'Game Boy Color'], 'gb gbc zip'], ['BigPEmu', '{rom}', ['Atari Jaguar']],
  ['BlastEm', '-m gen {rom}', ['Sega Genesis']], ['BlastEm', '{rom}', ['Sega CD']], ['BlastEm', '-m 32x {rom}', ['Sega 32X']], ['BlastEm', '-m sms {rom}', ['Sega Master System']], ['BlastEm', '-m gg {rom}', ['Game Gear']], ['BlastEm', '-m sg {rom}', ['SG-1000']],
  ['bsnes', '--fullscreen {rom}', ['Super Nintendo', 'Satellaview', 'SuFami Turbo']], ['Cemu', '-f -g {rom}', ['Wii U']],
  ['Citra', '{rom}', ['Nintendo 3DS']], ['Citron', '-f -g {rom}', ['Nintendo Switch']], ['ColEm', '-cv {rom}', ['ColecoVision']], ['Cxbx-Reloaded', '{rom}', ['Xbox'], 'default.xbe'],
  ['Demul', '-run=dc -image={rom}', ['Dreamcast']], ['DeSmuME', '{rom}', ['Nintendo DS']], ['DuckStation', '-batch -fullscreen -- {rom}', ['PlayStation']],
  ['Eden', '-f -g {rom}', ['Nintendo Switch']], ['Eglantine', '-f -g {rom}', ['Nintendo Switch 2']], ['Emulicious', '{rom}', ['Game Boy', 'Game Boy Color', 'Game Gear', 'Sega Master System']], ['ePSXe', '-nogui -loadbin {rom}', ['PlayStation'], 'cue iso ccd'],
  ['FCEUX', '{rom}', ['NES', 'Famicom Disk System']], ['FinalBurn Neo', '{name}', ['Arcade', 'Neo Geo']], ['FinalBurn Neo', 'neocdz -cd {rom}', ['Neo Geo CD'], 'cue'], ['Flycast', '{rom}', ['Dreamcast']],
  ['FS-UAE', '--fullscreen --config:amiga-model=CD32 {rom}', ['Amiga CD32']], ['FS-UAE', '--fullscreen --config:amiga-model=CDTV {rom}', ['Amiga CDTV']],
  ['Gearboy', '{rom}', ['Game Boy', 'Game Boy Color']], ['Gearcoleco', '{rom}', ['ColecoVision']], ['Geargrafx', '{rom}', ['TurboGrafx-16', 'TurboGrafx-CD', 'SuperGrafx']], ['Gearlynx', '{rom}', ['Atari Lynx']], ['Gearsystem', '{rom}', ['Sega Master System', 'Game Gear', 'SG-1000']],
  ['Gopher2600', '{rom}', ['Atari 2600']], ['Gopher64', '-f {rom}', ['Nintendo 64']], ['jgenesis', '--file-path {rom}', ['Sega Genesis', 'Sega CD', 'Sega Master System', 'Game Gear', 'NES', 'Super Nintendo', 'Game Boy', 'Game Boy Color']],
  ['Kega Fusion', '{rom}', ['Sega Genesis', 'Sega CD', 'Sega 32X', 'Sega Master System', 'Game Gear', 'SG-1000']], ['Kronos', '{rom}', ['Sega Saturn']], ['KytyPS5', '--fullscreen --game {rom}', ['PlayStation 5']], ['Lime3DS', '{rom}', ['Nintendo 3DS']], ['Mandarine', '{rom}', ['Nintendo 3DS']],
  ['melonDS', '-f {rom}', ['Nintendo DS']], ['mGBA', '-f {rom}', ['Game Boy Advance', 'Game Boy', 'Game Boy Color']], ['Mupen64Plus', '--fullscreen {rom}', ['Nintendo 64']], ['Nestopia UE', '{rom}', ['NES', 'Famicom Disk System']],
  ['NO$GBA', '{rom}', ['Game Boy Advance', 'Nintendo DS']], ['NooDS', '{rom}', ['Nintendo DS', 'Game Boy Advance']], ['openMSX', '-machine ColecoVision_SGM -cart {rom}', ['ColecoVision']],
  ['Panda3DS', '{rom}', ['Nintendo 3DS']], ['Parallel Launcher', '{rom}', ['Nintendo 64']], ['PCSX-Redux', '-run -iso {rom}', ['PlayStation'], 'cue iso chd'], ['PCSX2', '-batch -fullscreen -- {rom}', ['PlayStation 2']],
  ['Play!', '--fullscreen --disc {rom}', ['PlayStation 2'], 'iso chd cso isz'], ['PokeMini', '{rom}', ['Pokémon Mini']], ['PPSSPP', '--fullscreen {rom}', ['PSP']], ['PrimeHack', '-b -e {rom}', ['GameCube', 'Wii']], ['Project64', '{rom}', ['Nintendo 64']], ['puNES', '-u yes {rom}', ['NES', 'Famicom Disk System']],
  ['Redream', '{rom}', ['Dreamcast'], 'gdi cdi chd'], ["RMG (Rosalie's Mupen GUI)", '--nogui -q {rom}', ['Nintendo 64', 'Nintendo 64DD']], ['RPCS3', '--no-gui {rom}', ['PlayStation 3']], ['Ryujinx', '--fullscreen {rom}', ['Nintendo Switch']],
  ['SameBoy', '-f {rom}', ['Game Boy', 'Game Boy Color']], ['shadPS4', '-g {rom}', ['PlayStation 4']], ['SharpEmu', '{rom}', ['PlayStation 5']], ['simple64', '--nogui {rom}', ['Nintendo 64']], ['SkyEmu', '{rom}', ['Game Boy Advance', 'Game Boy', 'Game Boy Color', 'Nintendo DS']], ['Snes9x', '-fullscreen {rom}', ['Super Nintendo', 'Satellaview', 'SuFami Turbo']],
  ['SSF', '{rom}', ['Sega Saturn'], 'cue ccd iso'], ['Stella', '{rom}', ['Atari 2600']], ['Sudachi', '-f -g {rom}', ['Nintendo Switch']], ['suyu', '-f -g {rom}', ['Nintendo Switch']], ['VBA-M', '/f {rom}', ['Game Boy Advance', 'Game Boy', 'Game Boy Color']],
  ['Virtual Jaguar', '{rom}', ['Atari Jaguar']], ['Vita3K', '-r {foldername}', ['PlayStation Vita']], ['WinArcadia', '{rom}', ['Arcadia 2001']], ['xemu', '-full-screen -dvd_path {rom}', ['Xbox']], ['Xenia', '--fullscreen=true {rom}', ['Xbox 360']], ['Xenia Canary', '--fullscreen=true {rom}', ['Xbox 360']],
  ['Yaba Sanshiro', '-a -i {rom}', ['Sega Saturn']], ['Ymir', '{rom}', ['Sega Saturn']], ['yuzu', '-f -g {rom}', ['Nintendo Switch']], ['ZSNES', '{rom}', ['Super Nintendo'], 'sfc smc zip'],
];
// The dropdown's list: [label, file types, options, console, words to search]
const PRESETS = (() => {
  const by = Object.fromEntries(CONSOLES.map(c => [c[0], c])), out = [], add = (emu, name, args, exts) => { const c = by[name]; out.push([`${emu}: ${name}`, exts || c[1], args, name, `${emu} ${name} ${c[2]}`]); };
  EMULATORS.forEach(([emu, args, list, exts]) => list.forEach(n => add(emu, n, args, exts)));
  out.push(['Dolphin: GameCube and Wii', 'iso rvz gcm wbfs ciso gcz wad', '-b -e {rom}', 'GameCube and Wii', 'Dolphin Nintendo GameCube Wii gc ngc']);
  for (const [n, exts, , core, ares, med, mesen, mame] of CONSOLES) {
    if (core) add('RetroArch', n, `-f -L cores\\${core}_libretro.dll {rom}`);
    if (ares) add('ares', n, `--fullscreen --system "${ares}" {rom}`, exts.replace(' 7z', ''));
    if (med) add('Mednafen', n, `-force_module ${med} {rom}`, exts.replace(' 7z', ''));
    if (mesen) add('Mesen', n, '--fullscreen {rom}');
    if (mame) add('MAME', n, `-rompath "{folder};roms" ${mame}`);
  }
  add('MAME', 'Arcade', '-rompath "{folder};roms" {name}'); add('RetroArch', 'Arcade', '-f -L cores\\fbneo_libretro.dll {rom}');
  out.push(['RetroArch: pick a core', 'zip nes sfc smc md gba n64 z64', '-f -L cores\\CORE_NAME.dll {rom}', 'RetroArch', 'RetroArch pick a core']);
  out.sort((a, b) => a[0].localeCompare(b[0], 'en', { sensitivity: 'base' }));
  return [['Other', '', '{rom}', '', 'Other'], ...out];
})();
