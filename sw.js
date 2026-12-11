const C='dienste-v9';
const CORE=['./','./index.html','./pdfparse.js?v=8','./manifest.webmanifest','./kasi-icon-180.png','./kasi-icon-192.png','./kasi-icon-512.png','./splash.jpg'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  const same=u.origin===self.location.origin,font=/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if(!same&&!font)return; // Wetter immer direkt aus dem Netz
  const save=res=>{if(res&&(res.ok||res.type==='opaque')){const cp=res.clone();caches.open(C).then(c=>c.put(r,cp))}return res};
  if(font){e.respondWith(caches.match(r).then(x=>x||fetch(r).then(save)));return}
  // Eigene Dateien: immer zuerst frisch aus dem Netz, ohne Internet aus dem Speicher
  e.respondWith(fetch(r,{cache:'no-cache'}).then(save).catch(()=>caches.match(r).then(x=>x||(r.mode==='navigate'?caches.match('./index.html'):undefined))));
});
