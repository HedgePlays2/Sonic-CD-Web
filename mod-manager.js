/* Sonic CD Web - local mod library.
 * Packages are stored locally and never execute uploaded code.
 * Gameplay injection requires a mod-aware engine build; this port's current
 * remote Emscripten build does not expose that interface yet.
 */
(function(){
  'use strict';
  var DB='sonic-cd-mod-library', STORE='packages', dbPromise;
  var categories=['Sprites','Music','Characters','Levels','Scripts'];
  var $=function(id){return document.getElementById(id);};
  function openDB(){
    if(dbPromise)return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      if(!window.indexedDB){reject(new Error('This browser does not support local mod storage.'));return;}
      var req=indexedDB.open(DB,1);
      req.onupgradeneeded=function(){var d=req.result;if(!d.objectStoreNames.contains(STORE))d.createObjectStore(STORE,{keyPath:'id'});};
      req.onsuccess=function(){resolve(req.result);};req.onerror=function(){reject(req.error);};
    });return dbPromise;
  }
  function transaction(mode,work){
    return openDB().then(function(db){return new Promise(function(resolve,reject){
      var tx=db.transaction(STORE,mode),store=tx.objectStore(STORE),result;
      try{result=work(store);}catch(e){reject(e);return;}
      tx.oncomplete=function(){resolve(result);};tx.onerror=function(){reject(tx.error);};tx.onabort=function(){reject(tx.error||new Error('Storage transaction aborted'));};
    });});
  }
  function allMods(){return openDB().then(function(db){return new Promise(function(resolve,reject){var r=db.transaction(STORE,'readonly').objectStore(STORE).getAll();r.onsuccess=function(){resolve(r.result||[]);};r.onerror=function(){reject(r.error);};});});}
  function esc(s){return String(s||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function id(){return 'mod-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);}
  function inferCategories(paths){
    var text=paths.join(' ').toLowerCase(),found=[];
    if(/sprite|\.png|\.gif|\.webp|\.svg/.test(text))found.push('Sprites');
    if(/music|sound|audio|\.ogg|\.wav|\.mp3|\.flac/.test(text))found.push('Music');
    if(/character|sonic|tails|knuckles|amy/.test(text))found.push('Characters');
    if(/level|stage|zone|background|\.bin/.test(text))found.push('Levels');
    if(/script|\.js$|\.lua$|\.txt$/.test(text))found.push('Scripts');
    return found.length?found:['Uncategorized'];
  }
  function parseIni(s){
    var out={};String(s||'').split(/\r?\n/).forEach(function(line){var m=line.match(/^\s*([^;#][^=]*)=(.*)$/);if(m)out[m[1].trim().toLowerCase()]=m[2].trim();});return out;
  }
  function ensureZipReader(){
    if(window.JSZip)return Promise.resolve();
    return new Promise(function(resolve,reject){
      var script=document.createElement('script');
      script.src='https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
      script.onload=function(){window.JSZip?resolve():reject(new Error('ZIP reader failed to initialize.'));};
      script.onerror=function(){reject(new Error('Could not load the ZIP reader. Check your connection and try again.'));};
      document.head.appendChild(script);
    });
  }
  function readZip(file){
    return ensureZipReader().then(function(){return JSZip.loadAsync(file);}).then(function(zip){
      var paths=Object.keys(zip.files).filter(function(p){return !zip.files[p].dir;});
      var manifestPath=paths.find(function(p){return /(^|\/)(mod\.json|manifest\.json)$/i.test(p);});
      var iniPath=paths.find(function(p){return /(^|\/)mod\.ini$/i.test(p);});
      var metaPromise=manifestPath?zip.file(manifestPath).async('string').then(function(s){try{return JSON.parse(s);}catch(e){return {};}}):Promise.resolve({});
      var iniPromise=iniPath?zip.file(iniPath).async('string').then(parseIni):Promise.resolve({});
      return Promise.all([metaPromise,iniPromise]).then(function(values){
        var m=values[0]||{},ini=values[1]||{};
        var rawCats=m.categories||m.features||ini.categories||'';
        var cats=Array.isArray(rawCats)?rawCats: String(rawCats).split(/[,;|]/).map(function(x){return x.trim();}).filter(Boolean);
        if(!cats.length)cats=inferCategories(paths);
        return {paths:paths,name:m.name||m.title||ini.name||ini.title||file.name.replace(/\.zip$/i,''),author:m.author||ini.author||'Unknown',version:m.version||ini.version||'Unspecified',description:m.description||ini.description||'Imported ZIP package.',categories:cats,format:'ZIP',files:paths.length,hasModInfo:!!(manifestPath||iniPath)};
      });
    });
  }
  function inspectRSDK(file){
    return file.slice(0,4).arrayBuffer().then(function(buf){
      var magic=String.fromCharCode.apply(null,new Uint8Array(buf));
      if(magic!=='RSDK')throw new Error('This file does not have the expected RSDK archive header.');
      return {name:file.name.replace(/\.rsdk$/i,''),author:'Unknown',version:'RSDKv5 archive',description:'Native RSDK archive. Stored without modifying the original bytes.',categories:['Sprites','Music','Characters','Levels'],format:'RSDK',files:null,hasModInfo:false};
    });
  }
  function buildUI(){
    if($('mod-manager'))return;
    var host=document.createElement('section');host.id='mod-manager';host.setAttribute('role','dialog');host.setAttribute('aria-modal','true');host.setAttribute('aria-labelledby','mm-title');
    host.innerHTML='<div class="mm-window"><div class="mm-head"><div><div class="mm-kicker">Sonic CD Web</div><h2 id="mm-title">Mod Library</h2></div><button class="mm-close" id="mm-close" type="button">Close ✕</button></div><div class="mm-body"><div class="mm-warning"><b>Mod runtime status:</b> This build can import, inspect, store, export, and remove mod packages. The current remote game engine does not expose a mod-loading API, so imported mods are <b>not yet applied inside gameplay</b>. No uploaded scripts are executed.</div><div class="mm-actions"><button class="mm-primary" id="mm-import" type="button">＋ Import mod</button><input id="mm-file" type="file" accept=".zip,.rsdk,application/zip,application/octet-stream" hidden><button class="mm-secondary" id="mm-export-all" type="button">Export library list</button><span class="mm-count" id="mm-count">0 packages</span></div><div class="mm-progress" id="mm-progress"><i id="mm-progress-bar"></i></div><div class="mm-status" id="mm-status" aria-live="polite"></div><div class="mm-list" id="mm-list"><div class="mm-empty">Your mod library is empty. Import an .rsdk archive or a ZIP package to get started.</div></div><div class="mm-foot">Supported package types: native <b>.rsdk</b> archives and <b>.zip</b> packages. ZIP packages may include <code>mod.json</code> or <code>mod.ini</code> metadata. Files stay in this browser on this device. Large packages use your browser storage quota.</div></div></div>';
    document.body.appendChild(host);
    $('mm-close').addEventListener('click',close);
    host.addEventListener('click',function(e){if(e.target===host)close();});
    $('mm-import').addEventListener('click',function(){$('mm-file').click();});
    $('mm-file').addEventListener('change',function(){var f=this.files&&this.files[0];this.value='';if(f)importFile(f);});
    $('mm-export-all').addEventListener('click',exportList);
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&host.classList.contains('open'))close();});
    render();
  }
  function open(){buildUI();$('mod-manager').classList.add('open');render();document.body.style.overflow='hidden';}
  function close(){var h=$('mod-manager');if(h)h.classList.remove('open');document.body.style.overflow='';}
  function status(s){var el=$('mm-status');if(el)el.textContent=s||'';}
  function progress(on,p){var box=$('mm-progress'),bar=$('mm-progress-bar');if(!box)return;box.style.display=on?'block':'none';bar.style.width=(p||0)+'%';}
  function importFile(file){
    var ext=file.name.split('.').pop().toLowerCase();
    if(ext!=='zip'&&ext!=='rsdk'){status('Choose a .zip or .rsdk file.');return;}
    if(file.size>300*1024*1024){status('That file is over the 300 MB import limit.');return;}
    status('Checking '+file.name+'…');progress(true,15);
    var inspect=ext==='zip'?readZip(file):inspectRSDK(file);
    inspect.then(function(info){
      progress(true,75);
      var record=Object.assign({id:id(),fileName:file.name,size:file.size,addedAt:new Date().toISOString(),blob:file},info);
      return transaction('readwrite',function(store){store.put(record);}).then(function(){
        progress(false,0);status('Added '+info.name+' to your local library.');render();
      });
    }).catch(function(err){progress(false,0);status(err&&err.message?err.message:'Could not import this package.');});
  }
  function render(){
    if(!$('mm-list'))return;
    allMods().then(function(mods){
      $('mm-count').textContent=mods.length+' package'+(mods.length===1?'':'s');
      if(!mods.length){$('mm-list').innerHTML='<div class="mm-empty">Your mod library is empty. Import an .rsdk archive or a ZIP package to get started.</div>';return;}
      mods.sort(function(a,b){return String(b.addedAt).localeCompare(String(a.addedAt));});
      $('mm-list').innerHTML=mods.map(function(m){
        var tags=(m.categories||[]).map(function(c){return '<span class="mm-tag">'+esc(c)+'</span>';}).join('');
        var size=m.size<1048576?(m.size/1024).toFixed(0)+' KB':(m.size/1048576).toFixed(1)+' MB';
        return '<article class="mm-card"><div class="mm-fileicon">'+esc(m.format)+'</div><div class="mm-info"><div class="mm-name">'+esc(m.name)+'</div><div class="mm-meta">'+esc(m.author)+' · '+esc(m.version)+' · '+size+(m.files?' · '+m.files+' files':'')+'<br>'+esc(m.description)+'</div><div class="mm-tags">'+tags+'</div></div><button class="mm-remove" data-remove="'+esc(m.id)+'" type="button">Remove</button></article>';
      }).join('');
      $('mm-list').querySelectorAll('[data-remove]').forEach(function(btn){btn.addEventListener('click',function(){var key=btn.getAttribute('data-remove');if(!confirm('Remove this package from your local mod library?'))return;transaction('readwrite',function(store){store.delete(key);}).then(function(){status('Package removed.');render();}).catch(function(e){status(e.message);});});});
    }).catch(function(e){$('mm-list').innerHTML='<div class="mm-empty">Could not open local mod storage: '+esc(e.message)+'</div>';});
  }
  function exportList(){
    allMods().then(function(mods){
      var data=mods.map(function(m){return {name:m.name,fileName:m.fileName,format:m.format,author:m.author,version:m.version,categories:m.categories,description:m.description,size:m.size,addedAt:m.addedAt};});
      var blob=new Blob([JSON.stringify({application:'Sonic CD Web Mod Library',packages:data},null,2)],{type:'application/json'});
      var url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='sonic-cd-mod-library.json';a.click();setTimeout(function(){URL.revokeObjectURL(url);},1000);status('Library list exported.');
    }).catch(function(e){status(e.message);});
  }
  function attachButton(){
    var panel=document.querySelector('.control-panel');if(!panel||$('mod-manager-button'))return;
    var btn=document.createElement('button');btn.id='mod-manager-button';btn.className='game-btn';btn.type='button';btn.textContent='Mods';btn.title='Open Mod Library';btn.addEventListener('click',open);panel.appendChild(btn);
  }
  window.SonicCDModLoader={open:open,close:close,version:'0.1.0',runtimeIntegration:false};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){attachButton();buildUI();});
  else{attachButton();buildUI();}
  setTimeout(attachButton,1200);
})();