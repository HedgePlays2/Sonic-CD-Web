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
  function safeFolderName(value){var name=String(value||'mod').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48);return name||'mod';}
  // Convert queued ZIP packages into the directory layout expected by the RSDKv3 loader.
  function prepareRuntimeMount(){
    return ensureZipReader().then(allMods).then(function(mods){
      mods=mods.filter(function(m){return m.enabled===true;}).sort(function(a,b){return String(a.addedAt).localeCompare(String(b.addedAt));});
      var files=[],folders=[];
      return mods.reduce(function(chain,mod,index){return chain.then(function(){
        return JSZip.loadAsync(mod.blob).then(function(zip){
          var paths=Object.keys(zip.files).filter(function(p){return !zip.files[p].dir;});
          var iniPath=paths.find(function(p){var q=p.toLowerCase();return q==='mod.ini'||q.endsWith('/mod.ini');});
          if(!iniPath)throw new Error('Queued mod '+mod.name+' is missing mod.ini.');
          var base=iniPath.slice(0,iniPath.lastIndexOf('/')+1),folder='mod-'+safeFolderName(mod.id||mod.name)+'-'+index;
          var relative=paths.filter(function(p){return p.indexOf(base)===0;}).map(function(p){return p.slice(base.length);});
          if(!relative.some(function(p){var q=p.toLowerCase();return q.startsWith('data/')||q.startsWith('videos/');}))throw new Error('Queued mod '+mod.name+' has no Data/ or Videos/ folder.');
          folders.push(folder);
          return relative.reduce(function(fileChain,path){return fileChain.then(function(){
            if(!path||path.charAt(0)==='/'||path.split('/').some(function(part){return part==='..'||part==='.';}))return;
            var entry=zip.file(base+path);if(!entry)return;
            return entry.async('uint8array').then(function(bytes){files.push({path:'mods/'+folder+'/'+path,bytes:bytes});});
          });},Promise.resolve());
        });
      });},Promise.resolve()).then(function(){
        var config='[mods]\n'+folders.map(function(folder){return folder+'=true';}).join('\n')+'\n';
        files.push({path:'mods/modconfig.ini',bytes:new TextEncoder().encode(config)});
        return {files:files,modconfig:config,enabledCount:mods.length};
      });
    });
  }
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
  function readModZip(file){
    return ensureZipReader().then(function(){return JSZip.loadAsync(file);}).then(function(zip){
      var paths=Object.keys(zip.files).filter(function(p){return !zip.files[p].dir;});
      var iniPath=paths.find(function(p){return /(^|\/)mod\.ini$/i.test(p);});
      if(!iniPath)throw new Error('This ZIP is not an RSDKv3 mod: it must contain a mod.ini file.');
      return zip.file(iniPath).async('string').then(function(raw){
        var ini=parseIni(raw),base=iniPath.slice(0,iniPath.lastIndexOf('/')+1);
        var modPaths=paths.filter(function(p){return p.indexOf(base)===0;}).map(function(p){return p.slice(base.length);});
        if(!modPaths.some(function(p){return /^(Data|Videos)\//i.test(p);}))throw new Error('This RSDKv3 mod must include a Data/ or Videos/ folder beside mod.ini.');
        return {name:ini.name||file.name.replace(/\.zip$/i,''),author:ini.author||'Unknown',version:ini.version||'Unspecified',description:ini.description||'RSDKv3 mod package.',categories:inferCategories(modPaths),format:'RSDKv3 Mod',files:modPaths.length,hasModInfo:true,modFolder:base||'(ZIP root)',targetVersion:ini.targetversion||'3',txtScripts:String(ini.txtscripts||'false').toLowerCase()==='true'};
      });
    });
  }
  function readModFolder(fileList){
    return ensureZipReader().then(function(){
      var zip=new JSZip(),files=Array.prototype.slice.call(fileList||[]);
      if(!files.length)throw new Error('No files were selected.');
      files.forEach(function(file){zip.file(file.webkitRelativePath||file.name,file);});
      return zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:4}}).then(function(blob){
        var folder=(files[0].webkitRelativePath||files[0].name).split('/')[0];
        var named=new File([blob],folder+'.zip',{type:'application/zip'});
        return readModZip(named).then(function(info){info.format='RSDKv3 Folder';return {file:named,info:info};});
      });
    });
  }
  // Mount the prepared package files into an Emscripten RSDKv3 filesystem before callMain().
  function mountIntoFS(Module,gameDir){
    if(!Module||!Module.FS||typeof Module.FS.writeFile!=='function')return Promise.reject(new Error('The RSDKv3 engine filesystem is not ready.'));
    return prepareRuntimeMount().then(function(payload){
      var FS=Module.FS,root=String(gameDir||((typeof FS.cwd==='function'&&FS.cwd())||'/'));
      while(root.length>1&&root.charAt(root.length-1)==='/')root=root.slice(0,-1);
      function mkdirp(path){var current='';path.split('/').filter(Boolean).forEach(function(part){current+='/'+part;try{FS.mkdir(current);}catch(e){}});}
      payload.files.forEach(function(file){var full=root+'/'+file.path,dir=full.slice(0,full.lastIndexOf('/'));mkdirp(dir);FS.writeFile(full,file.bytes);});
      return {enabledCount:payload.enabledCount,fileCount:payload.files.length,modconfig:payload.modconfig};
    });
  }
  // Mount queued files during Emscripten preRun, after its virtual filesystem exists and before main().
  function installPreRunMount(){
    var Module=window.Module;
    if(!Module||!Array.isArray(Module.preRun)||Module.__sonicCDModMountHook)return false;
    Module.__sonicCDModMountHook=true;
    Module.preRun.push(function(){
      var dependency='sonic-cd-mod-mount';
      if(typeof Module.addRunDependency!=='function'||typeof Module.removeRunDependency!=='function'){
        console.warn('[mods] Emscripten dependency API is unavailable; mods were not mounted.');
        return;
      }
      Module.addRunDependency(dependency);
      prepareRuntimeMount().then(function(payload){
        if(typeof Module.FS_createPath!=='function'||typeof Module.FS_createDataFile!=='function'){
          throw new Error('This engine does not expose the filesystem helpers required for mod mounting.');
        }
        payload.files.forEach(function(file){
          var parts=file.path.split('/').filter(Boolean);
          var name=parts.pop();
          var directory=parts.join('/');
          Module.FS_createPath('/',directory,true,true);
          Module.FS_createDataFile('/'+directory,name,file.bytes,true,true,true);
        });
        console.log('[mods] Mounted '+payload.enabledCount+' queued mod(s), '+payload.files.length+' file(s) into the game filesystem.');
      }).catch(function(error){
        console.error('[mods] Could not mount queued mods:',error);
      }).then(function(){
        Module.removeRunDependency(dependency);
      });
    });
    return true;
  }
  function buildUI(){
    if($('mod-manager'))return;
    var host=document.createElement('section');host.id='mod-manager';host.setAttribute('role','dialog');host.setAttribute('aria-modal','true');host.setAttribute('aria-labelledby','mm-title');
    host.innerHTML='<div class="mm-window"><div class="mm-head"><div><div class="mm-kicker">Sonic CD Web</div><h2 id="mm-title">Mod Library</h2></div><button class="mm-close" id="mm-close" type="button">Close ✕</button></div><div class="mm-body"><div class="mm-warning"><b>Mod runtime status:</b> Queued packages are copied into the game virtual <code>mods/</code> folder before startup. Actual replacements require this engine build to include the RSDKv3 native mod loader. This library does not execute uploaded files as browser JavaScript.</div><div class="mm-actions"><button class="mm-primary" id="mm-import" type="button">＋ Import ZIP</button><button class="mm-secondary" id="mm-import-folder" type="button">Import mod folder</button><input id="mm-file" type="file" accept=".zip,application/zip" hidden><input id="mm-folder" type="file" webkitdirectory directory multiple hidden><button class="mm-secondary" id="mm-export-all" type="button">Export library list</button><span class="mm-count" id="mm-count">0 packages</span></div><div class="mm-progress" id="mm-progress"><i id="mm-progress-bar"></i></div><div class="mm-status" id="mm-status" aria-live="polite"></div><div class="mm-list" id="mm-list"><div class="mm-empty">Your mod library is empty. Import an RSDKv3 mod folder or a ZIP containing mod.ini to get started.</div></div><div class="mm-foot">Supported format: RSDKv3 mod folders or ZIPs containing <code>mod.ini</code> and mod assets. A <code>Data.rsdk</code> game archive is not itself a mod. Files stay in this browser on this device. Gameplay activation requires a mod-enabled engine.</div></div></div>';
    document.body.appendChild(host);
    $('mm-close').addEventListener('click',close);
    host.addEventListener('click',function(e){if(e.target===host)close();});
    $('mm-import').addEventListener('click',function(){$('mm-file').click();});
    $('mm-import-folder').addEventListener('click',function(){$('mm-folder').click();});
    $('mm-folder').addEventListener('change',function(){var files=this.files;this.value='';if(files&&files.length)importFolder(files);});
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
    if(ext!=='zip'){status('Choose a ZIP containing mod.ini, or import the extracted mod folder.');return;}
    if(file.size>300*1024*1024){status('That file is over the 300 MB import limit.');return;}
    status('Checking '+file.name+'…');progress(true,15);
    var inspect=readModZip(file);
    inspect.then(function(info){
      progress(true,75);
      var record=Object.assign({id:id(),fileName:file.name,size:file.size,addedAt:new Date().toISOString(),blob:file,enabled:false},info);
      return transaction('readwrite',function(store){store.put(record);}).then(function(){
        progress(false,0);status('Added '+info.name+' to your local library.');render();
      });
    }).catch(function(err){progress(false,0);status(err&&err.message?err.message:'Could not import this package.');});
  }
  function importFolder(files){
    status('Packing and checking RSDKv3 mod folder…');progress(true,10);
    readModFolder(files).then(function(result){
      progress(true,75);
      var file=result.file,info=result.info;
      var record=Object.assign({id:id(),fileName:file.name,size:file.size,addedAt:new Date().toISOString(),blob:file,enabled:false},info);
      return transaction('readwrite',function(store){store.put(record);}).then(function(){
        progress(false,0);status('Imported '+info.name+' as an RSDKv3 mod package.');render();
      });
    }).catch(function(err){progress(false,0);status(err&&err.message?err.message:'Could not import this mod folder.');});
  }
  function render(){
    if(!$('mm-list'))return;
    allMods().then(function(mods){
      $('mm-count').textContent=mods.length+' package'+(mods.length===1?'':'s');
      if(!mods.length){$('mm-list').innerHTML='<div class="mm-empty">Your mod library is empty. Import an extracted RSDKv3 mod folder or a ZIP containing mod.ini to get started.</div>';return;}
      mods.sort(function(a,b){return String(b.addedAt).localeCompare(String(a.addedAt));});
      $('mm-list').innerHTML=mods.map(function(m){
        var tags=(m.categories||[]).map(function(c){return '<span class="mm-tag">'+esc(c)+'</span>';}).join('');
        var size=m.size<1048576?(m.size/1024).toFixed(0)+' KB':(m.size/1048576).toFixed(1)+' MB';
        return '<article class="mm-card"><div class="mm-fileicon">'+esc(m.format)+'</div><div class="mm-info"><div class="mm-name">'+esc(m.name)+'</div><div class="mm-meta">'+esc(m.author)+' · '+esc(m.version)+' · '+size+(m.files?' · '+m.files+' files':'')+'<br>'+esc(m.description)+'</div><div class="mm-tags">'+tags+'</div></div><button class="mm-queue" data-toggle="'+esc(m.id)+'" type="button" aria-pressed="'+(m.enabled===true?'true':'false')+'">'+(m.enabled===true?'Queued':'Queue')+'</button><button class="mm-remove" data-remove="'+esc(m.id)+'" type="button">Remove</button></article>';
      }).join('');
      $('mm-list').querySelectorAll('[data-toggle]').forEach(function(btn){btn.addEventListener('click',function(){var key=btn.getAttribute('data-toggle');allMods().then(function(items){var item=items.find(function(m){return m.id===key;});if(!item)return;item.enabled=item.enabled!==true;return transaction('readwrite',function(store){store.put(item);});}).then(function(){status('Queue updated. This mod will be mounted on the next game launch.');render();}).catch(function(e){status(e.message);});});});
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
  var mountHookInstalled=installPreRunMount();
  window.SonicCDModLoader={open:open,close:close,prepareRuntimeMount:prepareRuntimeMount,mountIntoFS:mountIntoFS,installPreRunMount:installPreRunMount,version:'0.5.0',runtimeIntegration:mountHookInstalled};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){attachButton();buildUI();});
  else{attachButton();buildUI();}
  setTimeout(attachButton,1200);
})();