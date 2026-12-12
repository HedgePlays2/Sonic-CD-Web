/* Sonic CD Web - large-archive-aware local mod library.
 * The current remote game build does not expose the RSDKv3 native mod loader.
 * This manager stores and inspects packages; it does not claim to activate them.
 */
(function () {
  'use strict';

  var DB = 'sonic-cd-mod-library', STORE = 'packages', dbPromise;
  var $ = function (id) { return document.getElementById(id); };
  var ZIP_URL = 'https://cdn.jsdelivr.net/npm/@zip.js/zip.js@2.7.57/dist/zip.min.js';
  var FOLDER_FILE_LIMIT = 300 * 1024 * 1024;
  var MAX_ENTRIES = 100000;
  var MAX_INI_SIZE = 2 * 1024 * 1024;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error('This browser does not support local mod storage.'));
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('Could not open local storage.')); };
    });
    return dbPromise;
  }

  function transaction(mode, work) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, mode), result;
        try { result = work(tx.objectStore(STORE)); } catch (e) { reject(e); return; }
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error('Storage transaction failed.')); };
        tx.onabort = function () { reject(tx.error || new Error('Storage transaction was aborted.')); };
      });
    });
  }

  function allMods() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function loadZipLibrary() {
    if (window.zip && window.zip.ZipReader && window.zip.ZipWriter) return Promise.resolve(window.zip);
    if (window.__sonicCDZipPromise) return window.__sonicCDZipPromise;
    window.__sonicCDZipPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = ZIP_URL;
      script.onload = function () {
        if (window.zip && window.zip.ZipReader) resolve(window.zip);
        else reject(new Error('ZIP reader loaded but did not initialize.'));
      };
      script.onerror = function () { reject(new Error('Could not load the ZIP reader. Check your connection and retry.')); };
      document.head.appendChild(script);
    });
    return window.__sonicCDZipPromise;
  }

  function parseIni(raw) {
    var out = {};
    String(raw || '').split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*([^;#][^=]*)=(.*)$/);
      if (m) out[m[1].trim().toLowerCase()] = m[2].trim();
    });
    return out;
  }

  function safeRelativePath(path) {
    var p = String(path || '').replace(/\\/g, '/');
    if (!p || p.charAt(0) === '/' || /^[a-z]:/i.test(p)) return false;
    return !p.split('/').some(function (part) { return part === '..' || part === '.'; });
  }

  function inspectZip(blob) {
    return loadZipLibrary().then(async function (zip) {
      var reader = new zip.ZipReader(new zip.BlobReader(blob));
      try {
        var entries = await reader.getEntries();
        if (!entries.length) throw new Error('This ZIP is empty.');
        if (entries.length > MAX_ENTRIES) throw new Error('This archive contains too many entries to inspect safely.');
        var files = entries.filter(function (e) { return !e.directory; });
        var iniEntry = files.find(function (e) { return /(^|\/)mod\.ini$/i.test(e.filename); });
        if (!iniEntry) throw new Error('This ZIP is not an RSDKv3 mod: it must contain mod.ini.');
        if (!safeRelativePath(iniEntry.filename)) throw new Error('The mod.ini path is unsafe.');
        if (iniEntry.uncompressedSize > MAX_INI_SIZE) throw new Error('The mod.ini file is unexpectedly large.');
        var iniText = await iniEntry.getData(new zip.TextWriter());
        var ini = parseIni(iniText);
        var base = iniEntry.filename.slice(0, iniEntry.filename.lastIndexOf('/') + 1);
        var modFiles = files.filter(function (e) {
          return e.filename.indexOf(base) === 0 && safeRelativePath(e.filename.slice(base.length));
        });
        var hasAssets = modFiles.some(function (e) {
          var p = e.filename.slice(base.length).toLowerCase();
          return p.indexOf('data/') === 0 || p.indexOf('videos/') === 0;
        });
        if (!hasAssets) throw new Error('This mod needs a Data/ or Videos/ folder beside mod.ini.');
        var totalUncompressed = modFiles.reduce(function (sum, e) { return sum + (e.uncompressedSize || 0); }, 0);
        return {
          name: ini.name || blob.name.replace(/\.zip$/i, '') || 'Unnamed mod',
          author: ini.author || 'Unknown',
          version: ini.version || 'Unspecified',
          description: ini.description || 'RSDKv3 mod package.',
          format: 'RSDKv3 ZIP',
          files: modFiles.length,
          uncompressedSize: totalUncompressed,
          modFolder: base || '(ZIP root)',
          targetVersion: ini.targetversion || '3',
          txtScripts: String(ini.txtscripts || 'false').toLowerCase() === 'true'
        };
      } finally {
        await reader.close();
      }
    });
  }

  function checkStorageSpace(size) {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve();
    return navigator.storage.estimate().then(function (estimate) {
      if (!estimate.quota || typeof estimate.usage !== 'number') return;
      var available = estimate.quota - estimate.usage;
      if (size > available * 0.9) {
        throw new Error('Not enough estimated browser storage for this archive. Free up space or use a browser with more available storage.');
      }
    });
  }

  function makeId() {
    return 'mod-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function formatSize(bytes) {
    if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
    return (bytes / 1073741824).toFixed(2) + ' GB';
  }

  function buildUI() {
    if ($('mod-manager')) return;
    var host = document.createElement('section');
    host.id = 'mod-manager';
    host.setAttribute('role', 'dialog');
    host.setAttribute('aria-modal', 'true');
    host.setAttribute('aria-labelledby', 'mm-title');
    host.innerHTML =
      '<div class="mm-window"><div class="mm-head"><div><div class="mm-kicker">Sonic CD Web</div><h2 id="mm-title">Mod Library</h2></div><button class="mm-close" id="mm-close" type="button">Close ✕</button></div>' +
      '<div class="mm-body"><div class="mm-warning"><b>Engine compatibility:</b> Your current game engine is hosted externally and does not expose native RSDKv3 mod loading. This library can inspect and store mods, but cannot activate their gameplay changes yet. Saving a mod here does not mean it is running.</div>' +
      '<div class="mm-actions"><button class="mm-primary" id="mm-import" type="button">＋ Import ZIP</button><button class="mm-secondary" id="mm-import-folder" type="button">Import mod folder</button><input id="mm-file" type="file" accept=".zip,application/zip" hidden><input id="mm-folder" type="file" webkitdirectory directory multiple hidden><button class="mm-secondary" id="mm-export-all" type="button">Export library list</button><span class="mm-count" id="mm-count">0 packages</span></div>' +
      '<div class="mm-progress" id="mm-progress"><i id="mm-progress-bar"></i></div><div class="mm-status" id="mm-status" aria-live="polite"></div><div class="mm-list" id="mm-list"><div class="mm-empty">Your mod library is empty. Import an RSDKv3 mod ZIP or extracted folder.</div></div>' +
      '<div class="mm-foot">ZIP imports are inspected without extracting every game asset into memory. Large archives still need enough free browser storage. Data.rsdk is a game archive, not a mod. Mods remain stored on this device.</div></div></div>';
    document.body.appendChild(host);
    $('mm-close').addEventListener('click', close);
    host.addEventListener('click', function (e) { if (e.target === host) close(); });
    $('mm-import').addEventListener('click', function () { $('mm-file').click(); });
    $('mm-import-folder').addEventListener('click', function () { $('mm-folder').click(); });
    $('mm-folder').addEventListener('change', function () {
      var files = this.files; this.value = '';
      if (files && files.length) importFolder(files);
    });
    $('mm-file').addEventListener('change', function () {
      var file = this.files && this.files[0]; this.value = '';
      if (file) importFile(file);
    });
    $('mm-export-all').addEventListener('click', exportList);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && host.classList.contains('open')) close();
    });
    render();
  }

  function open() {
    buildUI();
    $('mod-manager').classList.add('open');
    render();
    document.body.style.overflow = 'hidden';
  }

  function close() {
    var host = $('mod-manager');
    if (host) host.classList.remove('open');
    document.body.style.overflow = '';
  }

  function status(message) {
    var el = $('mm-status');
    if (el) el.textContent = message || '';
  }

  function progress(show, percent) {
    var box = $('mm-progress'), bar = $('mm-progress-bar');
    if (!box) return;
    box.style.display = show ? 'block' : 'none';
    bar.style.width = (percent || 0) + '%';
  }

  function saveRecord(file, info) {
    return checkStorageSpace(file.size).then(function () {
      var record = Object.assign({
        id: makeId(), fileName: file.name, size: file.size,
        addedAt: new Date().toISOString(), blob: file, savedForFuture: false
      }, info);
      return transaction('readwrite', function (store) { store.put(record); }).then(function () { return record; });
    });
  }

  function importFile(file) {
    if (!/\.zip$/i.test(file.name)) {
      status('Choose a ZIP archive, or use Import mod folder for an extracted mod.');
      return;
    }
    status('Inspecting ZIP directory without unpacking its assets…');
    progress(true, 20);
    inspectZip(file).then(function (info) {
      progress(true, 70);
      return saveRecord(file, info);
    }).then(function (record) {
      progress(false, 0);
      status('Saved ' + record.name + ' (' + formatSize(record.size) + '). Its assets were not unpacked.');
      render();
    }).catch(function (error) {
      progress(false, 0);
      status(error && error.name === 'QuotaExceededError'
        ? 'The browser ran out of storage space. Remove other stored data and try again.'
        : (error && error.message ? error.message : 'Could not import this ZIP.'));
    });
  }

  function importFolder(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var total = files.reduce(function (sum, file) { return sum + file.size; }, 0);
    if (!files.length) return;
    if (total > FOLDER_FILE_LIMIT) {
      status('Folder import is limited to 300 MB because it must be packaged first. For larger mods, select the original ZIP instead.');
      return;
    }
    status('Packaging and checking the selected mod folder…');
    progress(true, 10);
    loadZipLibrary().then(async function (zip) {
      var writer = new zip.ZipWriter(new zip.BlobWriter('application/zip'));
      try {
        for (var i = 0; i < files.length; i++) {
          var path = files[i].webkitRelativePath || files[i].name;
          await writer.add(path, new zip.BlobReader(files[i]));
          progress(true, Math.min(65, 10 + Math.round((i + 1) / files.length * 55)));
        }
        return await writer.close();
      } catch (error) {
        try { await writer.close(); } catch (_) {}
        throw error;
      }
    }).then(function (blob) {
      var folderName = (files[0].webkitRelativePath || files[0].name).split('/')[0];
      try { Object.defineProperty(blob, 'name', { value: folderName + '.zip' }); } catch (_) {}
      progress(true, 75);
      return inspectZip(blob).then(function (info) {
        info.format = 'RSDKv3 Folder';
        return saveRecord(blob, info);
      });
    }).then(function (record) {
      progress(false, 0);
      status('Saved folder ' + record.name + '. Gameplay changes are not active in this engine.');
      render();
    }).catch(function (error) {
      progress(false, 0);
      status(error && error.message ? error.message : 'Could not import this folder.');
    });
  }

  function render() {
    if (!$('mm-list')) return;
    allMods().then(function (mods) {
      $('mm-count').textContent = mods.length + ' package' + (mods.length === 1 ? '' : 's');
      if (!mods.length) {
        $('mm-list').innerHTML = '<div class="mm-empty">Your mod library is empty. Import an RSDKv3 mod ZIP or extracted folder.</div>';
        return;
      }
      mods.sort(function (a, b) { return String(b.addedAt).localeCompare(String(a.addedAt)); });
      $('mm-list').innerHTML = mods.map(function (mod) {
        var size = formatSize(mod.size || 0);
        var expanded = formatSize(mod.uncompressedSize || 0);
        return '<article class="mm-card"><div class="mm-fileicon">RSDK</div><div class="mm-info"><div class="mm-name">' + esc(mod.name) + '</div>' +
          '<div class="mm-meta">' + esc(mod.author) + ' · ' + esc(mod.version) + ' · ZIP ' + size +
          '<br>' + (mod.uncompressedSize ? 'Assets: ' + expanded + ' · ' : '') + esc(mod.files || 0) + ' files' +
          '<br>' + esc(mod.description) + '</div><div class="mm-tags"><span class="mm-tag">Stored locally</span><span class="mm-tag">Not activated</span></div></div>' +
          '<button class="mm-queue" data-save="' + esc(mod.id) + '" type="button" aria-pressed="' + (mod.savedForFuture ? 'true' : 'false') + '">' + (mod.savedForFuture ? 'Saved' : 'Save') + '</button>' +
          '<button class="mm-remove" data-remove="' + esc(mod.id) + '" type="button">Remove</button></article>';
      }).join('');
      $('mm-list').querySelectorAll('[data-save]').forEach(function (button) {
        button.addEventListener('click', function () {
          var key = button.getAttribute('data-save');
          allMods().then(function (items) {
            var item = items.find(function (mod) { return mod.id === key; });
            if (!item) return;
            item.savedForFuture = !item.savedForFuture;
            return transaction('readwrite', function (store) { store.put(item); });
          }).then(function () { status('Library marker updated. This does not enable the mod in-game.'); render(); })
            .catch(function (error) { status(error.message); });
        });
      });
      $('mm-list').querySelectorAll('[data-remove]').forEach(function (button) {
        button.addEventListener('click', function () {
          var key = button.getAttribute('data-remove');
          if (!confirm('Remove this package from your local mod library?')) return;
          transaction('readwrite', function (store) { store.delete(key); })
            .then(function () { status('Package removed from this device.'); render(); })
            .catch(function (error) { status(error.message); });
        });
      });
    }).catch(function (error) {
      $('mm-list').innerHTML = '<div class="mm-empty">Could not open local mod storage: ' + esc(error.message) + '</div>';
    });
  }

  function exportList() {
    allMods().then(function (mods) {
      var data = mods.map(function (mod) {
        return {
          name: mod.name, fileName: mod.fileName, format: mod.format,
          author: mod.author, version: mod.version, description: mod.description,
          size: mod.size, uncompressedSize: mod.uncompressedSize,
          files: mod.files, addedAt: mod.addedAt, savedForFuture: !!mod.savedForFuture
        };
      });
      var blob = new Blob([JSON.stringify({ application: 'Sonic CD Web Mod Library', packages: data }, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = 'sonic-cd-mod-library.json'; link.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      status('Library list exported. Mod archive files themselves are not included in this list.');
    }).catch(function (error) { status(error.message); });
  }

  function attachButton() {
    var panel = document.querySelector('.control-panel');
    if (!panel || $('mod-manager-button')) return;
    var button = document.createElement('button');
    button.id = 'mod-manager-button';
    button.className = 'game-btn';
    button.type = 'button';
    button.textContent = 'Mods';
    button.title = 'Open Mod Library';
    button.addEventListener('click', open);
    panel.appendChild(button);
  }

  // Deliberately do not install an Emscripten preRun hook: this external engine
  // has no native mod-loader interface, so mounting files would imply support it lacks.
  window.SonicCDModLoader = {
    open: open,
    close: close,
    inspectZip: inspectZip,
    runtimeIntegration: false,
    version: '0.6.0'
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { attachButton(); buildUI(); });
  } else {
    attachButton();
    buildUI();
  }
  setTimeout(attachButton, 1200);
})();
