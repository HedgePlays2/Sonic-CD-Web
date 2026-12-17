# Sonic CD Web

A web version of **Sonic CD**, originally made by Crush Arcade.

**Play online:** https://hedgeplays2.github.io/Sonic-CD-Web/

## Controls

### Keyboard
- **Arrow keys:** Move
- **Z, X, or C:** Jump
- **Enter:** Start / confirm

### Touch controls
- On-screen directional buttons for movement
- **JUMP** sends the **X** key and holds it briefly so the game can register the tap
- **START** sends **Enter**

The START button is positioned beneath JUMP for easier use on touchscreens.

## Install as an app

This site includes Progressive Web App (PWA) support. Open the site in a supported browser and choose **Install app** or **Add to Home Screen** from the browser menu. It opens in its own app window when installed.

The service worker caches the app shell so the site can open offline, but the game engine and its large game-data files are hosted remotely. **The full game is not guaranteed to work offline**, especially before its required files have loaded.

## Credits

The original web port was made by **Crush Arcade**. This repository hosts the web version and additional adjustments, including touchscreen controls and PWA support.


## Mod Library

Use the **Mods** button in the game controls to open the local mod library.

1. **Import** an extracted RSDKv3 mod folder, or a ZIP containing `mod.ini` plus its `Data/` and/or `Videos/` files. The importer reads `Name`, `Description`, `Author`, `Version` and flags such as `TxtScripts`.
2. Press **Enable** on each mod you want to play.
3. Press **Restart game**. Mods load at startup only, so any change to the enabled set needs a restart.

Imported packages are stored in this browser using IndexedDB (clearing site data removes them). On every game start, each enabled mod is copied into the engine's virtual filesystem as `mods/<ModFolder>/...`, and `mods/modconfig.ini` is generated with a `[Mods]` section listing them (`<ModFolder>=y`).

**Engine check:** the game engine is hosted externally, so whether it honours the `mods/` folder depends on that build including RSDKv3's native mod loader. The Mod Library watches the engine's filesystem access and tells you at the top of the window whether the engine actually looked at `mods/` (loader present) or never touched it (no loader, so mods will not change gameplay). Test with a simple asset-replacement mod first. The game data itself remains externally hosted; this project does not redistribute it.
