/* Sonic CD Web - local mod library with runtime mounting (v0.7.1).
 *
 * What this does:
 *  1. Imports RSDKv3 mods (ZIP or extracted folder), validates mod.ini, stores them in IndexedDB.
 *  2. Lets you Enable / Disable each mod.
 *  3. Every time the game starts, a Module.preRun hook (with a run dependency, so the engine
 *     waits for it) copies each ENABLED mod into the engine's virtual filesystem:
 *         /mods/<ModFolder>/...        (the mod's files, incl. mod.ini, Data/, Videos/)
 *         /mods/modconfig.ini          ([Mods] section, "<ModFolder>=y" per enabled mod)
 *  4. A filesystem probe records whether the engine ever looks inside mods/. That tells you
 *     whether the hosted engine build actually contains RSDKv3's mod loader, instead of guessing.
 */
(function () {
  'use strict';

  var DB = 'sonic-cd-mod-library', STORE = 'packages', dbPromise;
  var $ = function (id) { return document.getElementById(id); };
  var ZIP_URL = 'https://cdn.jsdelivr.net/npm/@zip.js/zip.js@2.7.57/dist/zip.min.js';
  var FOLDER_FILE_LIMIT = 300 * 1024 * 1024;
  var MAX_ENTRIES = 100000;
  var MAX_INI_SIZE = 2 * 1024 * 1024;
  var MODS_ROOT = '/mods';
  var RUN_DEP = 'sonic-cd-mods';
  var BOOT_FLAG = 'sonic-cd-mods-booting';  // set while mods mount; cleared once the engine is up

  // Shared state for this page load (also exposed for debugging in the console).
  var probe = {
    mountRan: false,       // the preRun hook executed
    skipped: '',           // why mounting was skipped (safe mode / ?nomods), if it was
    running: false,        // the engine finished starting (postRun)
    startupIds: [],        // mods that were mounted at startup
    mounted: [],           // [{id, name, folder, files}]
    errors: [],            // human-readable mount problems
    touched: []            // mods/ paths the engine tried to open, stat or list
  };

  /* ---------- IndexedDB ---------- */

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

  /* ---------- ZIP helpers ---------- */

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
      var m = line.match(/^\s*([^;#\[][^=]*)=(.*)$/);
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
          name: ini.name || String(blob.name || '').replace(/\.zip$/i, '') || 'Unnamed mod',
          author: ini.author || 'Unknown',
          version: ini.version || 'Unspecified',
          description: ini.description || 'RSDKv3 mod package.',
          format: 'RSDKv3 ZIP',
          files: modFiles.length,
          uncompressedSize: totalUncompressed,
          modFolder: base || '(ZIP root)',
          zipBase: base,                       // exact prefix inside the ZIP ('' = root)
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

  /* ---------- Runtime: mount enabled mods into the engine filesystem ---------- */

  function mkdirp(FS, dir) {
    var cur = '';
    dir.split('/').filter(Boolean).forEach(function (part) {
      cur += '/' + part;
      try { FS.mkdir(cur); } catch (e) { /* already exists */ }
    });
  }

  function folderNameFor(mod, used) {
    var raw = (mod.zipBase && mod.zipBase.replace(/\/$/, '').split('/').pop()) ||
      (mod.modFolder && mod.modFolder !== '(ZIP root)' && mod.modFolder.replace(/\/$/, '').split('/').pop()) ||
      mod.name || 'mod';
    var name = String(raw).replace(/[^A-Za-z0-9._ -]/g, '_').trim() || 'mod';
    var unique = name, n = 2;
    while (used[unique.toLowerCase()]) unique = name + '-' + (n++);
    used[unique.toLowerCase()] = true;
    return unique;
  }

  function setLoadingText(text) {
    try { if (window.Module && typeof window.Module.setStatus === 'function') window.Module.setStatus(text); } catch (e) {}
  }

  async function mountEnabled(FS) {
    var mods = (await allMods()).filter(function (m) { return m.enabled; });
    mods.sort(function (a, b) { return String(a.addedAt).localeCompare(String(b.addedAt)); });
    mkdirp(FS, MODS_ROOT);

    var lines = ['[Mods]'], used = {};
    if (mods.length) {
      try { localStorage.setItem(BOOT_FLAG, '1'); } catch (_) {}
    }
    var zip = mods.length ? await loadZipLibrary() : null;

    for (var i = 0; i < mods.length; i++) {
      var mod = mods[i];
      var folder = folderNameFor(mod, used);
      var base = typeof mod.zipBase === 'string' ? mod.zipBase : (mod.modFolder === '(ZIP root)' ? '' : (mod.modFolder || ''));
      var reader = null, written = 0;
      try {
        setLoadingText('Mounting mod ' + (i + 1) + ' of ' + mods.length + ': ' + mod.name);
        reader = new zip.ZipReader(new zip.BlobReader(mod.blob));
        var allEntries = await reader.getEntries();
        var entries = allEntries.filter(function (x) {
          return !x.directory && x.filename.indexOf(base) === 0 && safeRelativePath(x.filename.slice(base.length));
        });
        for (var j = 0; j < entries.length; j++) {
          var e = entries[j];
          var rel = e.filename.slice(base.length);
          if (j % 20 === 0) setLoadingText('Mounting ' + mod.name + ': ' + j + ' of ' + entries.length + ' files');
          var target = MODS_ROOT + '/' + folder + '/' + rel;
          mkdirp(FS, target.slice(0, target.lastIndexOf('/')));
          var data = await e.getData(new zip.Uint8ArrayWriter());
          FS.writeFile(target, data);
          written++;
        }
        if (!written) throw new Error('no files found inside the package');
        lines.push(folder + '=y');
        probe.mounted.push({ id: mod.id, name: mod.name, folder: folder, files: written });
        probe.startupIds.push(mod.id);
      } catch (err) {
        probe.errors.push('Could not mount "' + mod.name + '": ' + (err && err.message ? err.message : err));
      } finally {
        if (reader) { try { await reader.close(); } catch (_) {} }
      }
    }

    FS.writeFile(MODS_ROOT + '/modconfig.ini', lines.join('\n') + '\n');
  }

  // Wrap a few FS calls so we can tell whether the engine ever looks at mods/.
  // Installed AFTER mounting so our own writes are not counted.
  function installProbe(FS) {
    if (!FS || FS.__sonicModProbe) return;
    FS.__sonicModProbe = true;
    var pattern = /(^|\/)mods(\/|$)|modconfig/i;
    ['open', 'stat', 'readdir'].forEach(function (fn) {
      var orig = FS[fn];
      if (typeof orig !== 'function') return;
      FS[fn] = function (path) {
        try {
          var p = typeof path === 'string' ? path : (path && path.path) || '';
          if (p && pattern.test(p) && probe.touched.indexOf(p) === -1 && probe.touched.length < 50) {
            probe.touched.push(p);
            if (window.__sonicCDModUIRefresh) window.__sonicCDModUIRefresh();
          }
        } catch (e) {}
        return orig.apply(this, arguments);
      };
    });
  }

  function installRuntimeHook() {
    var M = window.Module = window.Module || {};
    if (typeof M.preRun === 'function') M.preRun = [M.preRun];
    M.preRun = M.preRun || [];
    if (typeof M.postRun === 'function') M.postRun = [M.postRun];
    M.postRun = M.postRun || [];

    M.preRun.push(function () {
      probe.mountRan = true;
      var FSobj = (typeof FS !== 'undefined') ? FS : (M.FS || null);
      if (!FSobj) { probe.errors.push('The engine filesystem was not available, so mods could not be mounted.'); return; }
      var crashed = false;
      try { crashed = localStorage.getItem(BOOT_FLAG) === '1'; } catch (_) {}
      var forceOff = /[?&]nomods(=|&|$)/.test(location.search);
      if (forceOff || crashed) {
        probe.skipped = forceOff
          ? 'Mods were skipped because the page was opened with ?nomods.'
          : 'The last start with mods enabled never finished loading, so mods were skipped this time. Disable or remove the mod that caused it, then restart.';
        try { localStorage.removeItem(BOOT_FLAG); } catch (_) {}
        mkdirp(FSobj, MODS_ROOT);
        try { FSobj.writeFile(MODS_ROOT + '/modconfig.ini', '[Mods]\n'); } catch (_) {}
        installProbe(FSobj);
        return;
      }
      var add = (typeof addRunDependency === 'function') ? addRunDependency : M.addRunDependency;
      var rem = (typeof removeRunDependency === 'function') ? removeRunDependency : M.removeRunDependency;
      if (add) add(RUN_DEP);
      else probe.errors.push('Engine cannot wait for mods to finish mounting; mods may load too late.');
      mountEnabled(FSobj).catch(function (err) {
        probe.errors.push('Mod mounting failed: ' + (err && err.message ? err.message : err));
      }).then(function () {
        installProbe(FSobj);
        if (rem) rem(RUN_DEP);
      });
    });

    M.postRun.push(function () {
      probe.running = true;
      try { localStorage.removeItem(BOOT_FLAG); } catch (_) {}
      if (window.__sonicCDModUIRefresh) window.__sonicCDModUIRefresh();
    });
  }

  /* ---------- UI ---------- */

  function buildUI() {
    if ($('mod-manager')) return;
    var host = document.createElement('section');
    host.id = 'mod-manager';
    host.setAttribute('role', 'dialog');
    host.setAttribute('aria-modal', 'true');
    host.setAttribute('aria-labelledby', 'mm-title');
    host.innerHTML =
      '<div class="mm-window"><div class="mm-head"><div><div class="mm-kicker">Sonic CD Web</div><h2 id="mm-title">Mod Library</h2></div><button class="mm-close" id="mm-close" type="button">Close ✕</button></div>' +
      '<div class="mm-body"><div class="mm-warning" id="mm-diag" aria-live="polite"></div>' +
      '<div class="mm-actions"><button class="mm-primary" id="mm-import" type="button">＋ Import ZIP</button><button class="mm-secondary" id="mm-import-folder" type="button">Import mod folder</button><input id="mm-file" type="file" accept=".zip,application/zip" hidden><input id="mm-folder" type="file" webkitdirectory directory multiple hidden><button class="mm-secondary" id="mm-restart" type="button">⟳ Restart game</button><button class="mm-secondary" id="mm-export-all" type="button">Export library list</button><span class="mm-count" id="mm-count">0 packages</span></div>' +
      '<div class="mm-progress" id="mm-progress"><i id="mm-progress-bar"></i></div><div class="mm-status" id="mm-status" aria-live="polite"></div><div class="mm-list" id="mm-list"><div class="mm-empty">Your mod library is empty. Import an RSDKv3 mod ZIP or extracted folder.</div></div>' +
      '<div class="mm-foot">Enabled mods are copied into the game\'s virtual <code>mods/</code> folder each time the game starts, so changes need a restart. Mods stay stored on this device. Data.rsdk is a game archive, not a mod. Large mods use browser memory while the game runs.</div></div></div>';
    document.body.appendChild(host);
    $('mm-close').addEventListener('click', close);
    host.addEventListener('click', function (e) { if (e.target === host) close(); });
    $('mm-import').addEventListener('click', function () { $('mm-file').click(); });
    $('mm-import-folder').addEventListener('click', function () { $('mm-folder').click(); });
    $('mm-restart').addEventListener('click', function () { location.reload(); });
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
    window.__sonicCDModUIRefresh = function () { if ($('mod-manager') && $('mod-manager').classList.contains('open')) render(); };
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

  function renderDiag(mods) {
    var el = $('mm-diag');
    if (!el) return;
    var enabled = mods.filter(function (m) { return m.enabled; });
    var enabledIds = enabled.map(function (m) { return m.id; }).sort().join(',');
    var startupIds = probe.startupIds.slice().sort().join(',');
    var pending = probe.mountRan && !probe.skipped && enabledIds !== startupIds;
    var cls = 'mm-warning', html;

    if (!probe.mountRan) {
      html = '<b>Mods were not mounted this session.</b> The mod manager loaded after the game engine started. Reload the page and try again.';
    } else if (probe.skipped) {
      html = '<b>Mods are off for this launch.</b> ' + esc(probe.skipped);
    } else if (probe.errors.length) {
      html = '<b>Mount problem:</b> ' + probe.errors.map(esc).join('<br>');
    } else if (probe.touched.length) {
      cls = 'mm-note';
      html = '<b>Mod loader detected.</b> The engine opened <code>' + esc(probe.touched[0]) + '</code>, so this build can read the mods folder. ' +
        probe.mounted.length + ' mod' + (probe.mounted.length === 1 ? '' : 's') + ' mounted this session.';
    } else if (probe.running) {
      html = '<b>Mounted, but the engine never looked at the mods folder.</b> ' + probe.mounted.length + ' mod' + (probe.mounted.length === 1 ? ' was' : 's were') +
        ' copied into <code>mods/</code>, yet this engine build has not tried to read it. It most likely has no RSDKv3 mod loader, so mods will not change gameplay until the hosted engine is swapped for a build that includes one.';
    } else {
      cls = 'mm-note';
      html = 'Waiting for the game engine to start…';
    }
    if (pending) html += '<br><b>You changed which mods are enabled.</b> Press <b>Restart game</b> to apply the change.';
    el.className = cls;
    el.innerHTML = html;
    var restart = $('mm-restart');
    if (restart) restart.className = pending ? 'mm-primary' : 'mm-secondary';
  }

  function saveRecord(file, info) {
    return checkStorageSpace(file.size).then(function () {
      var record = Object.assign({
        id: makeId(), fileName: file.name, size: file.size,
        addedAt: new Date().toISOString(), blob: file, enabled: false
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
      status('Saved ' + record.name + ' (' + formatSize(record.size) + '). Press Enable, then Restart game to play it.');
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
      status('Saved folder ' + record.name + '. Press Enable, then Restart game to play it.');
      render();
    }).catch(function (error) {
      progress(false, 0);
      status(error && error.message ? error.message : 'Could not import this folder.');
    });
  }

  function render() {
    if (!$('mm-list')) return;
    allMods().then(function (mods) {
      renderDiag(mods);
      $('mm-count').textContent = mods.length + ' package' + (mods.length === 1 ? '' : 's');
      if (!mods.length) {
        $('mm-list').innerHTML = '<div class="mm-empty">Your mod library is empty. Import an RSDKv3 mod ZIP or extracted folder.</div>';
        return;
      }
      var mountedIds = probe.mounted.map(function (m) { return m.id; });
      mods.sort(function (a, b) { return String(b.addedAt).localeCompare(String(a.addedAt)); });
      $('mm-list').innerHTML = mods.map(function (mod) {
        var size = formatSize(mod.size || 0);
        var expanded = formatSize(mod.uncompressedSize || 0);
        var isMounted = mountedIds.indexOf(mod.id) !== -1;
        var stateTag = mod.enabled
          ? (isMounted ? '<span class="mm-tag mm-tag-on">Mounted this session</span>' : '<span class="mm-tag mm-tag-on">Loads on next start</span>')
          : '<span class="mm-tag">Disabled</span>';
        return '<article class="mm-card"><div class="mm-fileicon">RSDK</div><div class="mm-info"><div class="mm-name">' + esc(mod.name) + '</div>' +
          '<div class="mm-meta">' + esc(mod.author) + ' · ' + esc(mod.version) + ' · ZIP ' + size +
          '<br>' + (mod.uncompressedSize ? 'Assets: ' + expanded + ' · ' : '') + esc(mod.files || 0) + ' files' +
          '<br>' + esc(mod.description) + '</div><div class="mm-tags"><span class="mm-tag">Stored locally</span>' + stateTag + '</div></div>' +
          '<button class="mm-queue" data-toggle="' + esc(mod.id) + '" type="button" aria-pressed="' + (mod.enabled ? 'true' : 'false') + '">' + (mod.enabled ? 'Enabled' : 'Enable') + '</button>' +
          '<button class="mm-remove" data-remove="' + esc(mod.id) + '" type="button">Remove</button></article>';
      }).join('');
      $('mm-list').querySelectorAll('[data-toggle]').forEach(function (button) {
        button.addEventListener('click', function () {
          var key = button.getAttribute('data-toggle'), nowEnabled;
          allMods().then(function (items) {
            var item = items.find(function (mod) { return mod.id === key; });
            if (!item) return;
            item.enabled = !item.enabled;
            nowEnabled = item.enabled;
            return transaction('readwrite', function (store) { store.put(item); });
          }).then(function () {
            status((nowEnabled ? 'Enabled' : 'Disabled') + '. Press Restart game to apply the change.');
            render();
          }).catch(function (error) { status(error.message); });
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
          files: mod.files, addedAt: mod.addedAt, enabled: !!mod.enabled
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

  // Must run synchronously, before the (async) engine script starts.
  installRuntimeHook();

  window.SonicCDModLoader = {
    open: open,
    close: close,
    inspectZip: inspectZip,
    probe: probe,
    runtimeIntegration: true,
    version: '0.7.1'
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { attachButton(); buildUI(); });
  } else {
    attachButton();
    buildUI();
  }
  setTimeout(attachButton, 1200);
})();
