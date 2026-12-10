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

- Import an extracted RSDKv5 mod folder directly, or import a ZIP containing its `mod.ini` and mod files.
- The importer reads standard RSDKv5 metadata such as name, author, version, description, target version, and logic file.
- Imported packages are stored in this browser using IndexedDB. Removing browser site data may remove the local library.
- The library can export a JSON inventory of its packages.

**Important:** the current game still uses an external Emscripten engine build that does not expose the RSDKv5 ModAPI. The library now accepts the actual RSDKv5 mod-folder format, but imported mods are not yet activated in gameplay. In-game activation requires replacing or rebuilding the engine with the mod-loader-enabled RSDKv5U WebAssembly port and connecting its virtual filesystem to this library. Uploaded scripts are never executed by the library.
