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

- Import native `.rsdk` archives or `.zip` mod packages.
- ZIP packages can include a `mod.json` or `mod.ini` file for their name, author, version, description, and categories.
- Imported packages are stored in this browser using IndexedDB. Removing browser site data may remove the local library.
- The library can export a JSON inventory of its packages.

**Important:** this web port currently loads its Emscripten game engine and `Data.rsdk` from an external build that does not expose a mod-loading API. The library can store and inspect packages, but it does not yet apply mods in gameplay. Actual in-game mod activation requires a mod-aware engine build and integration with its RSDK filesystem/archive loader. Uploaded scripts are never executed by the library.
