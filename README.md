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

- Import an extracted RSDKv3 mod folder directly, or import a ZIP containing `mod.ini` plus its `Data/` and/or `Videos/` files.
- The importer reads the RSDKv3 metadata fields: `Name`, `Description`, `Author`, `Version`, and flags such as `TxtScripts`.
- Imported packages are stored in this browser using IndexedDB. Use **Queue** on a package to include it in the next RSDKv3 engine mount. Removing browser site data may remove the local library.
- The library can export a JSON inventory of its packages.

**Important:** queued mods are prepared for mounting, but gameplay activation is not live yet. The current game still uses its existing external Emscripten build. A promising replacement is the open-source [RSDKv3 WebAssembly engine](https://github.com/wasm-gaming/rsdkv3-wasm), which is built from the RSDKv3 decompilation and accepts `Data.rsdk` at runtime. Its SDK currently does not expose a mod-files payload, so the remaining integration is to mount the queued files into the engine's virtual filesystem before `callMain()` and verify real mods in-game. The game data itself remains externally hosted; this project does not redistribute it.
