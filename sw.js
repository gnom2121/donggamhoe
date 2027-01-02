const C='donggam-v16';
const CORE=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()));});
/* 이 앱의 옛 보관함만 지운다. 같은 주소를 쓰는 다른 앱의 보관함은 건드리지 않는다 */
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('donggam-')&&k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const q=e.request;if(q.method!=='GET')return;
  const same=new URL(q.url).origin===location.origin;
  if(q.mode==='navigate'){
    /* 화면은 새 판 먼저(4초 안에), 안 되면 저장해 둔 판 */
    e.respondWith(caches.open(C).then(async c=>{
      const net=fetch(q,{cache:'no-cache'}).then(r=>{if(r&&r.ok&&r.headers.get('content-type')?.includes('text/html'))c.put('./',r.clone());return r;}).catch(()=>null);
      const quick=await Promise.race([net,new Promise(r=>setTimeout(()=>r(null),4000))]);
      return quick||await c.match('./')||await net||Response.error();
    }));
    return;
  }
  e.respondWith(caches.open(C).then(async c=>{
    const hit=await c.match(q,{ignoreSearch:same});
    if(hit?.ok&&!same)return hit; /* 판이 고정된 바깥 글꼴은 다시 받지 않는다. 글꼴 목록(opaque)은 전처럼 새로 받는다 */
    const net=fetch(q).then(r=>{if(r&&(r.ok||r.type==='opaque'))c.put(q,r.clone());return r;}).catch(()=>hit);
    return hit||net;
  }));
});
