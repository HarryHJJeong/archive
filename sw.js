// 인터넷이 되면 항상 최신 화면을, 안 되면 저장해 둔 화면을 보여준다
const C='archive-3',F=['/','/manifest.webmanifest','/icon-192.png','/favicon.svg'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;
 e.respondWith(fetch(e.request).catch(()=>caches.match(e.request.mode==='navigate'?'/':e.request).then(r=>r||Response.error())));
});
