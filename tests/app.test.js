// 동감회 회귀 시험. 실행: node tests/app.test.js  (Playwright와 Chromium이 있어야 함)
// 공유 기록 서버는 흉내만 낸다. 진짜 서버를 비롯한 바깥 통신은 모두 막으므로 모임 기록을 건드리지 않는다.
const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert');
const root=path.join(__dirname,'..'),file=process.argv[2]||path.join(root,'index.html'),swFile=process.argv[3]||path.join(root,'sw.js');
const html=fs.readFileSync(file,'utf8'),KEY='cg-settle-v1',tests=[];
const test=(name,fn)=>tests.push([name,fn]);
let browser;

async function ctx({srv,store,...o}={}){
  const c=await browser.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',reducedMotion:'reduce',...o});
  await c.route('**/*',async r=>{
    const q=r.request();
    if(q.url()==='https://app.test/')return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
    if(srv&&q.url().startsWith('https://script.google.com/')){
      const x=await srv(JSON.parse(q.postData()));
      return x?r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(x)}):r.abort();
    }
    return r.abort();
  });
  if(store)await c.addInitScript(([k,v])=>{localStorage.getItem(k)||localStorage.setItem(k,v);},[KEY,JSON.stringify(store)]);
  return c;
}
async function open(c){const p=await c.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));await p.goto('https://app.test/');return p;}
/* 명단의 삭제 단추: 한 번 누르고, 더블클릭으로 보지 않을 만큼 있다가 한 번 더 */
const remove=async d=>{await d.click();assert.equal(await d.textContent(),'정말 삭제');await d.page().waitForTimeout(450);await d.click();};
const state=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);
async function play(p,f=['150','100','50']){
  for(let i=0;i<f.length;i++){const c=p.locator('.chip:not(.ed)').nth(i);if(await c.getAttribute('aria-pressed')!=='true')await c.click();}
  for(let i=0;i<f.length;i++)await p.locator('input[id^="f-"]').nth(i).fill(f[i]);
}
async function login(p,key='x'){await p.click('#syncbtn');await p.fill('#pwin',key);await p.click('#pwok');await p.waitForFunction(()=>!/불러오는/.test(document.querySelector('#syncst').textContent));}
/* 서버의 답을 붙잡아 두었다가 보낸다 */
const gate=()=>{let go;const w=new Promise(r=>go=r);return{w,go};};
const synced=p=>p.waitForFunction(()=>!/불러오는/.test(document.querySelector('#syncst').textContent));
const rowsOf=h=>h.rows.map(r=>({id:h.id,c:h.c,t:h.t,name:r.name,b:r.b,f:r.f}));
const game=(id,c,names)=>({id,s:0,t:c,c,rows:names.map(name=>({name,b:1e5,f:1e5,p:0,amt:0,take:1e5,net:0})),notes:[]});

test('정산: 무작위 5만 판에서 낸 돈과 받은 돈, 총액 합계가 맞는다',async()=>{
  const calc=new Function(html.match(/<script id="calc">([\s\S]*?)<\/script>/)[1]+';return calc')();
  let s=7;const rnd=n=>(s=(s*1103515245+12345)&0x7fffffff)%n;
  for(let i=0;i<50000;i++){
    const ps=Array.from({length:3+rnd(8)},(_,j)=>({id:'p'+j,name:'n'+j,b:(1+rnd(300))*1000,f:rnd(600)*1000}));
    let d=ps.reduce((a,p)=>a+p.b-p.f,0);for(const p of ps){const f=Math.max(0,p.f+d);d-=f-p.f;p.f=f;}
    const r=calc(ps),sum=(a,k)=>a.reduce((x,y)=>x+y[k],0),why=JSON.stringify(ps);
    if(r.rows.some(x=>x.p))assert.equal(r.out,r.inn,why);
    assert.equal(sum(r.rows,'take'),sum(ps,'b'),why);
    for(const x of r.rows)assert(x.amt%1000===0&&x.amt>=Math.abs(x.p)*.7-1e-6,why);
  }
});
test('저장하고 다시 열어도 기록이 그대로다',async()=>{
  const c=await ctx(),p=await open(c);await play(p);await p.click('#save');const a=await state(p);await p.reload();const b=await state(p);
  assert.equal(a.hist.length,1);assert.deepEqual(b.hist,a.hist);assert.equal(await p.locator('details').count(),1);assert.deepEqual(p.errs,[]);
});
test('창을 두 개 열어도 서로의 기록을 덮어쓰지 않는다',async()=>{
  const c=await ctx(),a=await open(c),b=await open(c);await play(a);await a.click('#save');
  await b.waitForSelector('details');await b.locator('.chip:not(.ed)').nth(5).click();
  assert.equal((await state(b)).hist.length,1);assert.equal((await state(b)).players.filter(p=>p.on).length,4);
});
test('저장 공간이 차면 저장했다고 하지 않는다',async()=>{
  const c=await ctx(),p=await open(c);await play(p);
  await p.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError');};});
  await p.click('#save');assert.match(await p.textContent('#toast'),/못했어요/);
});
for(const [n,res] of [['답에 기록 목록이 없으면',{ok:true}],['보낸 게임이 답에 없으면',{ok:true,rows:[]}],['답이 오지 않으면',null],['서버가 오류를 알리면',{ok:false,err:'lock'}]])
  test('공유 기록: '+n+' 이 기기의 기록을 지우지 않는다',async()=>{
    const c=await ctx({srv:()=>res}),p=await open(c);await play(p);await p.click('#save');await login(p);
    const s=await state(p);assert.equal(s.hist.length,1);assert.equal(s.hist[0].s,0);assert.equal(await p.getAttribute('#syncst','class'),'bad');
  });
test('공유 기록: 못 보낸 게임은 다음에 보내고, 다른 사람 기록과 합친다',async()=>{
  let db=rowsOf(game('other',Date.now()-864e5,['가','나','다'])),down=true;
  const c=await ctx({srv:b=>{if(!down)for(const h of b.save)db.push(...rowsOf(h));return{ok:true,rows:db};}}),p=await open(c);
  await play(p);await p.click('#save');await login(p);assert.equal((await state(p)).hist.length,2);
  down=false;await p.click('#syncbtn');await p.waitForFunction(()=>/연결됨/.test(document.querySelector('#syncst').textContent));
  const s=await state(p);assert.equal(s.hist.length,2);assert(s.hist.every(h=>h.s===1));assert.equal(new Set(db.map(r=>r.id)).size,2);
});
test('공유 기록: 남이 지운 게임은 내가 고쳤더라도 되살리지 않는다',async()=>{
  let db=[];const c=await ctx({srv:b=>{for(const h of b.save)if(!db.gone)db.push(...rowsOf(h));return{ok:true,rows:db};}}),p=await open(c);
  await play(p);await p.click('#save');await login(p);assert.equal((await state(p)).hist[0].s,1);
  db=[];db.gone=true;await p.locator('input[id^="f-"]').nth(0).fill('140');await p.locator('input[id^="f-"]').nth(1).fill('110');await p.click('#save');
  await p.waitForFunction(()=>!document.querySelector('details'));assert.equal((await state(p)).hist.length,0);
});
test('공유 기록: 고친 내용이 서버에 저장되지 않으면 되돌리지 않고 다시 보낸다',async()=>{
  const db=new Map();let stuck=false;
  const c=await ctx({srv:b=>{for(const h of b.save)if(!stuck)db.set(h.id,rowsOf(h));return{ok:true,rows:[...db.values()].flat()};}}),p=await open(c),F=p.locator('input[id^="f-"]');
  await play(p);await p.click('#save');await login(p);
  stuck=true;await F.nth(0).fill('140');await F.nth(1).fill('110');await p.click('#save');await p.waitForFunction(()=>/보내지 못했어요/.test(document.querySelector('#syncst').textContent));
  assert.equal((await state(p)).hist[0].rows[0].f,140000);
  stuck=false;await p.click('#syncbtn');await p.waitForFunction(()=>/연결됨/.test(document.querySelector('#syncst').textContent));
  const s=await state(p);assert.equal(s.hist[0].s,1);assert.equal(s.hist[0].rows[0].f,140000);
});
test('공유 기록: 다른 사람이 나중에 고친 내용은 내 것으로 덮지 않는다',async()=>{
  const db=new Map();const c=await ctx({srv:b=>{for(const h of b.save)db.set(h.id,rowsOf(h));if(db.late)for(const r of [...db.values()].flat()){r.t=Date.now()+1000;r.f=1e5;}return{ok:true,rows:[...db.values()].flat()};}}),p=await open(c);
  await play(p);await p.click('#save');await login(p);db.late=true;await p.locator('input[id^="f-"]').nth(0).fill('140');await p.locator('input[id^="f-"]').nth(1).fill('110');await p.click('#save');
  await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).hist[0].rows.every(r=>r.f===1e5),KEY);assert.match(await p.textContent('#syncst'),/연결됨/);
});
test('비밀번호: 기억하기를 끄면 기기에 남지 않고, 기억한 것도 지울 수 있다',async()=>{
  const c=await ctx({srv:b=>({ok:b.key==='x',err:'pass',rows:b.save.flatMap(rowsOf)})}),p=await open(c),con=()=>p.waitForFunction(()=>/연결됨/.test(document.querySelector('#syncst').textContent));
  assert(!await p.isVisible('#forget'));await p.click('#syncbtn');await p.fill('#pwin','x');await p.uncheck('#pwkeep');await p.click('#pwok');await con();
  assert(!(await state(p)).key);await p.reload();await con(); // 같은 창에서는 새로 고쳐도 이어진다
  const q=await open(c);assert.match(await q.textContent('#syncst'),/미연결/);await login(q);assert.equal((await state(q)).key,'x');
  await q.click('#forget');await q.click('#dyes');assert.match(await q.textContent('#syncst'),/미연결/);assert.equal((await state(q)).key,'');assert(!await q.isVisible('#forget'));
});
test('비밀번호가 틀리면 기록은 두고 비밀번호만 다시 묻는다',async()=>{
  const c=await ctx({srv:()=>({ok:false,err:'pass'})}),p=await open(c);await play(p);await p.click('#save');await login(p);
  const s=await state(p);assert.equal(s.hist.length,1);assert.equal(s.key,'');assert.match(await p.textContent('#syncst'),/비밀번호가 맞지/);
});
test('금액: 가운데를 고쳐도 커서가 제자리이고, 여섯 자리를 넘으면 잘라 넣지 않는다',async()=>{
  const c=await ctx(),p=await open(c);await play(p);const i=p.locator('input[id^="b-"]').nth(0);
  await i.fill('1234');await i.evaluate(e=>e.setSelectionRange(3,3));await p.keyboard.type('56');assert.equal(await i.inputValue(),'125,634');
  await i.fill('1000000');assert.equal(await i.inputValue(),'125,634');assert.match(await p.innerText('#toast'),/여섯 자리까지/);
});
test('명단: 같은 이름 둘은 막고, 특별한 이름도 기록이 깨지지 않는다',async()=>{
  const c=await ctx(),p=await open(c),add=async n=>{await p.click('#add');await p.keyboard.type(n);};
  await p.click('#edopen');await add('홍길동');await add('홍길동');await p.click('#edone');
  assert(await p.isVisible('#eds'));assert.match(await p.textContent('#toast'),/같은 이름/);
  await p.keyboard.press('Control+A');await p.keyboard.type('constructor');await p.click('#edone');assert(!await p.isVisible('#eds'));
  await play(p,['150','100','50']);const F=p.locator('input[id^="f-"]');for(let i=0;i<await F.count();i++)await F.nth(i).fill('100');
  await p.click('#save');await p.click('#edopen');
  await remove(p.locator('.er button').nth(await p.locator('.er input').evaluateAll(a=>a.findIndex(e=>e.value==='constructor'))));
  await p.click('#edone');await p.reload();assert.deepEqual(p.errs,[]);assert.equal(await p.locator('details').count(),1);
});
test('이름이 빈 채 꺼졌던 기록도 열린다',async()=>{
  const c=await ctx({store:{players:[{id:'a',on:true,b:'100000',f:''},{id:'b',name:' ',on:true,b:'100000',f:''}],hist:[],cur:null,dirty:false}}),p=await open(c);
  assert.deepEqual(p.errs,[]);assert.equal(await p.locator('.chip:not(.ed)').first().textContent(),'이름 없음');
});
test('창이 떠 있는 동안 뒤 화면은 눌리지 않고, 닫으면 누르던 단추로 돌아온다',async()=>{
  const c=await ctx(),p=await open(c);await play(p,['150','100','60']);
  for(const [btn,box] of [['save','#dlg'],['edopen','#eds'],['syncbtn','#pw']]){
    await p.click('#'+btn);
    for(let i=0;i<4;i++){await p.keyboard.press('Tab');assert(await p.evaluate(b=>document.activeElement===document.body||!!document.activeElement.closest(b),box),btn);}
    await p.keyboard.press('Escape');assert(!await p.isVisible(box));assert.equal(await p.evaluate(()=>document.activeElement.id),btn);
  }
});
test('명단의 「정말 삭제」는 5초 뒤 풀리고, 더블클릭이 아니라 따로 두 번 눌러야 지워진다',async()=>{
  const c=await ctx(),p=await open(c);await p.click('#edopen');const d=p.locator('.er button').first(),n=async()=>(await state(p)).players.length,all=await p.locator('#el .er').count();
  await d.click();assert.equal(await d.textContent(),'정말 삭제');await p.waitForTimeout(5300);assert.equal(await d.textContent(),'삭제');
  await d.dblclick();assert.equal(await p.locator('#el .er').count(),all);await p.waitForTimeout(450);await d.click();assert.equal(await n(),all-1);
});
test('게임 삭제는 물음 창에서 확인해야 지워지고, 더블클릭이 답으로 들어가지 않는다',async()=>{
  let db=[];const c=await ctx({srv:q=>{db=db.filter(r=>!q.del.includes(r.id)).concat(q.save.flatMap(rowsOf));return{ok:true,rows:db};}}),p=await open(c),d=p.locator('[data-hdel]'),left=()=>p.locator('details').count();
  await play(p);await p.click('#save');await p.click('summary');await d.click();assert.match(await p.textContent('#dlgt'),/^1번째 게임을 삭제/);assert.doesNotMatch(await p.textContent('#dlgm'),/공유/);
  const b=await p.locator('#dyes').boundingBox();await p.mouse.click(b.x+b.width/2,b.y+b.height/2);assert(await p.isVisible('#dlg'));assert.equal(await left(),1);
  await p.click('#dno');assert.equal(await left(),1);assert.equal(await p.evaluate(()=>document.activeElement.textContent),'이 게임 삭제');
  await login(p);await d.click();assert.match(await p.textContent('#dlgm'),/공유 기록에서도 사라지고 되돌릴 수 없어요/);await p.click('#dyes');await synced(p);assert.equal(await left(),0);assert.equal(db.length,0);
});
const look=(l,pseudo)=>l.evaluate((e,q)=>{const s=getComputedStyle(e,q);return{text:s.content,bold:s.fontWeight,color:s.color};},pseudo);
test('정산 표: 냄과 받음으로 쓰고 차액만 굵게, 합계가 틀리면 흐리게 하고 고치라고 알린다',async()=>{
  const c=await ctx(),p=await open(c),x=p.locator('#tb .x b'),gray='rgb(86, 96, 114)';await play(p);
  assert.equal((await look(x.nth(0),'::before')).text,'"냄 "');assert.equal((await look(x.nth(2),'::before')).text,'"받음 "');
  const ok=await look(x.nth(0));assert.equal(ok.bold,'700');assert.notEqual(ok.color,gray);assert.equal((await look(p.locator('#tb td:nth-child(4)').first())).bold,'400');
  await p.locator('input[id^="f-"]').nth(1).fill('130');const bad=await look(x.nth(0));assert.equal(bad.bold,'400');assert.equal(bad.color,gray);assert.match(await p.textContent('#fn'),/30천원 많아요\. 잘못 넣은 칸을 고쳐/);
  await p.locator('input[id^="f-"]').nth(1).fill('100');assert.deepEqual(await look(x.nth(0)),ok);
});
test('단위는 표 위에 한 번만 적고, 안내문도 표와 같은 천원으로 쓴다',async()=>{
  const c=await ctx(),p=await open(c);await play(p,['150','120','60']);const t=await p.innerText('section[aria-label="정산 표"]');
  assert.equal(t.match(/단위: 천원/g).length,1);assert.doesNotMatch(t,/\d원|\(천원\)/);await play(p,['200','200','200']);assert.match(await p.textContent('#fn'),/남는 210천원을/);
});
test('알림은 저장 단추와 공유 기록 문구를 가리지 않고, 4초 동안 보인다',async()=>{
  let moved=0,p;
  for(const height of [844,780,667]){const c=await ctx({viewport:{width:390,height}});p=await open(c);
  for(const f of [['150','100','50'],['150','100','50','100'],['150','100','50','100','100'],['150','100','50','100','100','100'],['150','100','50','100','100','100','100']]){
    await play(p,f);await p.click('#save');assert(await p.isVisible('#toast'));
    const [hit,up]=await p.evaluate(()=>{const [a,...bs]=['toast','sync','save'].map(i=>document.getElementById(i).getBoundingClientRect());return[a.top<0||a.bottom>innerHeight||bs.some(b=>a.top<b.bottom&&a.bottom>b.top),!!document.getElementById('toast').style.marginBottom];});assert(!hit,height+' '+f.length+'명');moved+=up;
    await p.click('#reset');
  }}
  assert(moved>0);await p.waitForTimeout(3000);assert(await p.isVisible('#toast'));await p.waitForSelector('#toast',{state:'hidden',timeout:2000});
});
test('물음 창: 합계가 틀리면 「수정하기」를 권하고, 고치던 게임은 앞서 저장한 것이 남는다고 알린다',async()=>{
  const c=await ctx(),p=await open(c),main=()=>p.locator('#dlg .main').textContent(),F=p.locator('input[id^="f-"]');
  await play(p,['150','120','60']);await p.click('#save');assert.equal(await main(),'수정하기');await p.click('#dno');
  await F.nth(2).fill('');await p.click('#reset');assert.equal(await main(),'새 게임 시작');assert.match(await p.textContent('#dlgm'),/이번 게임은 저장되지 않아요/);await p.click('#dno');
  await play(p);await p.click('#save');await F.nth(0).fill('');await p.click('#reset');assert.match(await p.textContent('#dlgm'),/앞서 저장한 1번째 게임은 그대로 남아요/);await p.click('#dyes');assert.equal((await state(p)).hist[0].rows[0].f,150000);
});
test('비밀번호를 비우고 「연결」을 누르면 넣으라고 알린다',async()=>{
  const c=await ctx(),p=await open(c);await p.click('#syncbtn');await p.click('#pwok');assert(await p.isVisible('#pw'));assert.equal(await p.innerText('#pwmsg'),'비밀번호를 넣어 주세요');assert.equal(await p.evaluate(()=>document.activeElement.id),'pwin');
  await p.keyboard.type('x');assert(await p.isHidden('#pwmsg'));await p.fill('#pwin','');await p.keyboard.press('Enter');assert(await p.isVisible('#pwmsg'));await p.click('#pwno');await p.click('#syncbtn');assert(await p.isHidden('#pwmsg'));
});
test('지난 기록: 최근 5일만 펴 두고 나머지는 단추로 더 본다. 누적은 모든 날을 더한다',async()=>{
  const hist=Array.from({length:17},(_,i)=>game('g'+i,Date.now()-i*864e5,['가','나','다'])),c=await ctx({store:{players:[],hist,cur:null,dirty:false}}),p=await open(c),days=()=>p.locator('.day:not(.all)').count();
  assert.equal(await days(),5);assert.match(await p.textContent('.day.all'),/17일 · 17게임/);assert.match(await p.textContent('#older'),/12일 남음/);
  await p.click('#older');assert.equal(await days(),15);assert.equal(await p.evaluate(()=>[...document.querySelectorAll('.day:not(.all) h3')].indexOf(document.activeElement)),5);
  await p.click('#older');assert.equal(await days(),17);assert.equal(await p.locator('#older').count(),0);assert.deepEqual(p.errs,[]);
});
test('글자판으로 저장하거나 지운 뒤에도 그 자리에서 이어 간다',async()=>{
  const c=await ctx({viewport:{width:1280,height:800}}),p=await open(c),at=()=>p.evaluate(()=>{const e=document.activeElement;return e.id||e.closest('details')?.dataset.id||e.closest('.er')?.querySelector('input').value||e.tagName;});
  const yes=async()=>{await p.keyboard.press('Enter');await p.waitForTimeout(450);await p.keyboard.press('Tab');await p.keyboard.press('Enter');};
  await play(p);await p.focus('#save');await p.keyboard.press('Enter');assert.equal(await at(),'save');assert.equal(await p.textContent('#save'),'저장됨');
  const t=(await state(p)).hist[0].t;await p.keyboard.press('Enter');assert.equal((await state(p)).hist[0].t,t);assert.equal((await state(p)).hist.length,1);
  await p.click('#reset');await play(p);await p.click('#save');const [second,first]=(await state(p)).hist.map(h=>h.id);
  for(const s of await p.locator('summary').all())await s.click();
  await p.locator('[data-hdel]').first().focus();await yes();assert.deepEqual((await state(p)).hist.map(h=>h.id),[second]);assert.equal(await at(),second);
  await p.locator('[data-hdel]').focus();await yes();assert.equal(await at(),'histT');
  await p.click('#edopen');const names=await p.locator('#el input').evaluateAll(a=>a.map(e=>e.value)),d=p.locator('#el button').first();await d.focus();await p.keyboard.press('Enter');await p.waitForTimeout(450);await p.keyboard.press('Enter');assert.equal(await p.locator('#el .er').count(),names.length-1);assert.equal(await p.evaluate(()=>document.activeElement.value),names[1]);
  for(let i=0;i<3;i++){await p.keyboard.press('Enter');await p.waitForTimeout(450);}assert.equal(await p.locator('#el .er').count(),names.length-1); // Enter를 누르고 있어도 다음 사람은 지우지 않는다
});
test('휴대폰: 고른 이름은 옅은 바탕으로, 제목과 단추는 양쪽 끝 줄에 맞춘다',async()=>{
  const c=await ctx(),p=await open(c);await p.locator('.chip').first().click();await p.mouse.move(0,0);
  assert.equal(await p.locator('.chip').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(233, 240, 249)');
  const x=await p.evaluate(()=>{const r=q=>document.querySelector(q).getBoundingClientRect();return[r('h1').left,r('#histT').left,r('#syncst').left,r('.card').left,390-r('#toHist').right,390-r('#syncbtn').right];});assert.deepEqual(x,Array(6).fill(16));
});
test('정산 표: 70% 규칙을 적어 두고, 별표는 한 사람씩 쉬운 말로 설명한다',async()=>{
  const c=await ctx(),p=await open(c),notes=()=>p.locator('#fn span').allTextContents().then(a=>a.map(t=>t.replace(/^\* .*: /,'')));
  assert.match(await p.textContent('.rule'),/70%/);
  for(const [f,want] of [[['199','67','67','67'],['돌려줄 돈이 모자라 2천원을 더 내요']],[['1','133','133','133'],['남는 돈 2천원을 더 받아요']],[['151','149','50','50'],['공동 꼴등이 똑같이 받도록 1천원을 더 내요','남는 돈 1천원을 더 받아요','남는 돈 1천원을 더 받아요']]]){await play(p,f);assert.deepEqual(await notes(),want);}
});
test('지난 기록: 낸 돈과 받은 돈을 보여 주고, 합계가 틀린 게임에는 표시한다',async()=>{
  const c=await ctx(),p=await open(c),g=p.locator('details');await play(p);await p.click('#save');await p.click('#reset');await play(p,['150','120','60']);await p.click('#save');await p.click('#dyes');
  const text=async i=>(await g.nth(i).textContent()).replace(/\s+/g,' ');
  assert.match(await text(0),/차액.*냄 35.*0.*받음 35/);assert.doesNotMatch(await text(0),/불일치/);assert.match(await text(1),/불일치 \+30/);
});
test('지난 기록: 불러오는 중이거나 실패했을 때 저장된 정산이 없다고 하지 않는다',async()=>{
  let g=gate(),res=null;const c=await ctx({srv:async()=>{await g.w;return res;}}),p=await open(c),t=()=>p.textContent('#hl');assert.match(await t(),/없어요/);
  await p.click('#syncbtn');await p.fill('#pwin','x');await p.click('#pwok');assert.match(await t(),/불러오는 중/);g.go();await synced(p);assert.match(await t(),/불러오지 못했어요/);
  res={ok:true,rows:[]};await p.click('#syncbtn');await synced(p);assert.match(await t(),/저장된 정산이 없어요/);
});
test('정산 표: 비운 최초 칸은 나갈 때 100으로 채우고, 빈 최종 칸에는 테두리가 있다',async()=>{
  const c=await ctx(),p=await open(c),b=p.locator('input[id^="b-"]').nth(1),line=l=>l.evaluate(e=>getComputedStyle(e).boxShadow);await play(p);
  await b.fill('');assert.equal(await p.textContent('#st'),'입력 중');await b.blur();assert.equal(await b.inputValue(),'100');assert.equal(await p.textContent('#st'),'합계 일치');assert((await state(p)).players.every(q=>q.b==='100000'));
  await b.fill('');await p.reload();assert.equal(await b.inputValue(),'100');
  const f=p.locator('input[id^="f-"]').nth(1);assert.equal(await line(f),'none');await f.fill('');await f.blur();assert.match(await line(f),/rgb\(86, 96, 114\)/);
});
test('PC: Tab은 최종 칸끼리 이어 가고, 최초 칸은 Shift+Tab으로 간다',async()=>{
  const c=await ctx({viewport:{width:1280,height:800}}),p=await open(c),at=()=>p.evaluate(()=>{const e=document.activeElement;return e.id[0]+[...document.querySelectorAll('#tb tr')].indexOf(e.closest('tr'));});await play(p);
  await p.locator('input[id^="f-"]').first().focus();const seen=[];for(const k of ['Tab','Tab','Shift+Tab','Tab'])seen.push((await p.keyboard.press(k),await at()));assert.deepEqual(seen,['f1','f2','b2','f2']);
  await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.id),'save');
});
test('명단: 기록이 있는 사람의 이름을 바꿀 때만 누적이 나뉜다고 알리고, 단추마다 누구 것인지 읽힌다',async()=>{
  const c=await ctx(),p=await open(c),i=p.locator('#el input'),note=n=>p.locator('.er').nth(n).locator('.rn').textContent();await play(p);await p.click('#save');await p.click('#edopen');
  const old=await i.nth(0).inputValue();await i.nth(0).fill('새이름');assert.equal(await note(0),`이름을 바꾸면 지난 누적은 「${old}」에 그대로 남아요`);await i.nth(0).fill(old);assert.equal(await note(0),'');await i.nth(5).fill('다른이름');assert.equal(await note(5),'');
  const d=p.locator('.er button').nth(1),who=await i.nth(1).inputValue();assert.equal(await i.nth(1).getAttribute('aria-label'),who+' 이름');assert.equal(await d.getAttribute('aria-label'),who+' 삭제');await d.click();assert.equal(await d.getAttribute('aria-label'),who+' 정말 삭제');
  assert.equal(await p.locator('[role=status] #toast').count(),1);
});
test('금액: 소수, 만, 음수를 붙여 넣으면 다른 금액으로 바꾸지 않고 앞의 값을 두고 알린다',async()=>{
  const c=await ctx(),p=await open(c);await play(p);const i=p.locator('input[id^="f-"]').first();
  for(const t of ['1.5','15만','-50','150원','.','-'])for(const old of ['120','']){await i.fill(old);await p.evaluate(()=>document.querySelector('#toast').hidden=true);await i.fill(t);assert.equal(await i.inputValue(),old,t);assert.match(await p.innerText('#toast'),/숫자만/);}
  await i.fill('150,000');assert.equal(await i.inputValue(),'150,000');await i.fill('');await i.pressSequentially('1a2');assert.equal(await i.inputValue(),'12');
});
test('기기에 저장하지 못하는 동안에도 입력 안내는 그대로, 저장했다는 알림은 실패로 보인다',async()=>{
  const c=await ctx(),p=await open(c);await play(p);const i=p.locator('input[id^="f-"]').first(),msg=()=>p.innerText('#toast');
  await p.evaluate(()=>{const s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(this===localStorage)throw new DOMException('full','QuotaExceededError');return s.call(this,k,v);};});
  await i.fill('130');assert.equal(await msg(),'이 기기에 저장하지 못했어요');
  await i.fill('1.5');assert.match(await msg(),/^숫자만 넣어 주세요/);await i.fill('1234567');assert.match(await msg(),/^여섯 자리까지/);
  await i.fill('150');await p.click('#save');assert.equal(await msg(),'이 기기에 저장하지 못했어요');
});
test('안드로이드 「뒤로」는 앱을 나가지 않고 열린 창만 닫는다',async()=>{
  /* 브라우저의 닫기 요청은 PC에서 Esc로도 온다. 앱의 Esc 처리를 막아 닫기 요청만 남긴다 */
  const c=await ctx(),p=await open(c),back=async()=>{await p.evaluate(()=>addEventListener('keydown',e=>e.stopImmediatePropagation(),{capture:true,once:true}));await p.keyboard.press('Escape');};
  await play(p,['150','100','60']);
  for(const [btn,box] of [['save','#dlg'],['syncbtn','#pw'],['edopen','#eds']]){await p.click('#'+btn);assert(await p.isVisible(box));await back();await p.waitForSelector(box,{state:'hidden',timeout:2000});}
  assert.equal((await state(p)).hist.length,0);
  await p.click('#edopen');const n=p.locator('.er input').first(),name=await n.inputValue();await n.fill(await p.locator('.er input').nth(1).inputValue());await back();await p.waitForTimeout(100);assert(await p.isVisible('#eds'));
  await n.fill(name);await back();await p.waitForSelector('#eds',{state:'hidden',timeout:2000});
});
test('글자판만으로 참가자를 이어서 고를 수 있다',async()=>{
  const c=await ctx({viewport:{width:1280,height:800}}),p=await open(c);await p.locator('.chip').first().focus();
  for(let i=0;i<3;i++){await p.keyboard.press('Space');await p.keyboard.press('Tab');}
  assert.deepEqual(await p.locator('.chip').evaluateAll(a=>a.slice(0,4).map(e=>e.getAttribute('aria-pressed'))),['true','true','true','false']);
});
test('PC 기록 표는 이름이 길고 금액이 커도 옆으로 밀리지 않는다',async()=>{
  const h=game('a',Date.now()-36e5,['열두글자나되는긴이름임','가나다','라마바']);for(const r of h.rows)Object.assign(r,{b:1e8,f:2e8,p:1e8,amt:7e7,take:13e7,net:3e7});
  const c=await ctx({viewport:{width:1366,height:768},store:{players:[],hist:[h],cur:null,dirty:false}}),p=await open(c);await p.click('summary');
  assert(await p.locator('details .hb').evaluate(b=>b.scrollWidth<=b.clientWidth));
});
test('정산 표에서 이름이 잘려 두 사람이 똑같이 보이지 않는다',async()=>{
  const names=['홍길동A','홍길동B','열두글자나되는긴이름임'];
  for(const width of [320,390,701])for(const f of ['100000','100000000']){
    const c=await ctx({viewport:{width,height:800},store:{players:names.map((name,i)=>({id:'p'+i,name,on:true,b:f,f})),hist:[],cur:null,dirty:false}}),p=await open(c);
    assert.deepEqual(await p.locator('#tb .nm').evaluateAll(a=>a.filter(e=>e.scrollWidth>e.clientWidth||e.scrollHeight>e.clientHeight+1).map(e=>e.textContent)),[],width+' '+f);await c.close();
  }
});
test('지난해 기록에는 연도가 붙고, 기기를 휴대폰이라고 하지 않는다',async()=>{
  const y=new Date().getFullYear()-1,c=await ctx({viewport:{width:1440,height:900},store:{players:[],hist:[game('a',Date.UTC(y,5,15,12),['가','나','다'])],cur:null,dirty:false}}),p=await open(c);
  assert.match(await p.locator('.day:not(.all) h3').innerText(),new RegExp(y+'년 6월 15일 \\(.\\)'));assert(!/이 휴대폰/.test(await p.evaluate(()=>document.body.textContent.replace(/<script[\s\S]*/,''))));
});
test('좁은 화면에서 누적 금액이 오른쪽 끝에 맞고, 큰 금액을 치는 동안 칸이 크게 움직이지 않는다',async()=>{
  const c=await ctx({viewport:{width:360,height:700},isMobile:true,hasTouch:true,store:{players:Array.from({length:7},(_,i)=>({id:'p'+i,name:'사람'+i,on:true,b:'100000',f:'100000'})),hist:[game('a',Date.now()-36e5,['가나다라마바사아자차카타'])],cur:null,dirty:false}}),p=await open(c);
  assert(await p.evaluate(()=>{const t=document.querySelector('.day.all table'),r=document.createRange();r.selectNodeContents(t.querySelector('tbody td:last-child'));return Math.abs(t.getBoundingClientRect().right-r.getBoundingClientRect().right)<3;}));
  const F=p.locator('input[id^="f-"]').nth(6);await F.click();const top=()=>F.evaluate(e=>e.getBoundingClientRect().top),y=await top();
  await p.keyboard.type('100000');assert.deepEqual(await p.evaluate(()=>['#t','#t tr','#t th','#t input'].map(q=>document.querySelector(q).closest('[role]').getAttribute('role'))),['table','row','columnheader','cell']);
  assert(Math.abs(await top()-y)<=16,`움직임 ${await top()-y}px`); // 맨 위에서는 화면을 더 올릴 수 없어 표가 좁아진 만큼(12px 안팎)은 남는다
});
test('작은 휴대폰에서 접힌 게임을 펼치면 큰 금액도 화면 안에 들어간다',async()=>{
  const h=game('a',Date.now()-36e5,['가나다','라마바','사아자']);for(const r of h.rows)Object.assign(r,{b:1e8,f:2e8,p:1e8,amt:7e7,take:13e7,net:3e7});
  const c=await ctx({viewport:{width:320,height:640},isMobile:true,hasTouch:true,store:{players:[],hist:[h],cur:null,dirty:false}}),p=await open(c);
  await p.click('summary');await p.waitForFunction(()=>{const b=document.querySelector('details .hb');return b.querySelector('table').className&&b.scrollWidth<=b.clientWidth;},null,{timeout:3000});
});
test('공유 기록: 빈 줄이나 글자로 된 시각, 금액이 섞여 있어도 게임을 제대로 읽는다',async()=>{
  const r=(name,f)=>({id:'g1',c:'2026-12-29 21:51',t:'2026-12-29 21:51',name,b:'100,000',f});
  const c=await ctx({srv:()=>({ok:true,rows:[r('가','150,000'),r('나',1e5),r('다','50000'),null,{id:'',c:'',t:'',name:'',b:'',f:''}]})}),p=await open(c);await login(p);
  assert.equal(await p.locator('details').count(),1);const t=await p.innerText('#hl');assert.match(t,/12월 29일/);assert.doesNotMatch(t,/NaN|Invalid/);
  assert.deepEqual((await state(p)).hist[0].rows.map(x=>[x.b,x.f]),[[1e5,15e4],[1e5,1e5],[1e5,5e4]]);
});
test('공유 기록: 사파리처럼 빈칸 있는 시각을 못 읽는 브라우저에서도 날짜가 맞다',async()=>{
  const r=name=>({id:'g1',c:'2026-12-29 21:51',t:'2026-12-29 21:51',name,b:1e5,f:1e5});
  const c=await ctx({srv:()=>({ok:true,rows:[r('가'),r('나'),r('다')]})});await c.addInitScript(()=>{const P=Date.parse;Date.parse=s=>/^\d{4}-\d\d-\d\d \d/.test(s)?NaN:P(s);});
  const p=await open(c);await login(p);assert.match(await p.innerText('#hl'),/12월 29일/);const c0=(await state(p)).hist[0].c;assert.equal(await p.evaluate(c=>new Date(c).getHours(),c0),21);
});
test('공유 기록: 서버가 지우지 못한 게임은 되살리지 않고, 알린 뒤 다시 보낸다',async()=>{
  let db=rowsOf(game('g1',Date.now()-36e5,['가','나','다'])),works=false;
  const c=await ctx({srv:q=>{if(works)db=db.filter(r=>!q.del.includes(r.id));return{ok:true,rows:db};}}),p=await open(c);await login(p);
  await p.click('summary');await p.click('[data-hdel]');await p.click('#dyes');await synced(p);
  assert.equal(await p.locator('details').count(),0);assert.match(await p.textContent('#syncst'),/삭제 1건/);
  works=true;await p.click('#syncbtn');await synced(p);assert.match(await p.textContent('#syncst'),/연결됨/);assert.deepEqual((await state(p)).del,[]);assert.equal(db.length,0);
});
test('공유 기록: 인터넷이 끊긴 동안 저장한 게임은 인터넷이 돌아오면 바로 보낸다',async()=>{
  let db=[],off=false;const c=await ctx({srv:q=>{if(off)return null;db.push(...q.save.flatMap(rowsOf));return{ok:true,rows:db};}}),p=await open(c);await login(p);
  off=true;await c.setOffline(true);await play(p);await p.click('#save');await synced(p);assert.match(await p.textContent('#syncst'),/인터넷/);assert.equal(db.length,0);
  off=false;await c.setOffline(false);await p.waitForFunction(()=>/연결됨/.test(document.querySelector('#syncst').textContent),null,{timeout:4000});assert.equal(db.length,3);
});
test('공유 기록: 답을 기다리는 사이 비밀번호를 바꾸면 앞의 답이 새 비밀번호를 지우지 않는다',async()=>{
  const g=gate(),c=await ctx({srv:async q=>{if(q.key==='old'){await g.w;return{ok:false,err:'pass'};}return{ok:true,rows:[]};}}),p=await open(c);
  await p.click('#syncbtn');await p.fill('#pwin','old');await p.click('#pwok');await p.click('#forget');await p.click('#dyes');assert.match(await p.textContent('#syncst'),/미연결/);
  await p.click('#syncbtn');await p.fill('#pwin','new');await p.click('#pwok');g.go();await p.waitForFunction(()=>/연결됨|맞지/.test(document.querySelector('#syncst').textContent));
  assert.match(await p.textContent('#syncst'),/연결됨/);assert.equal((await state(p)).key,'new');
});
test('공유 기록: 답을 기다리는 사이 비밀번호를 지우면 연결됐다고 하지 않는다',async()=>{
  const g=gate(),c=await ctx({srv:async()=>{await g.w;return{ok:true,rows:[]};}}),p=await open(c);
  await p.click('#syncbtn');await p.fill('#pwin','x');await p.click('#pwok');await p.click('#forget');await p.click('#dyes');
  const done=p.waitForResponse(/script\.google/);g.go();await done;await p.waitForTimeout(150);assert.match(await p.textContent('#syncst'),/미연결/);
});
test('공유 기록: 답을 기다리는 사이 다른 창이 저장한 게임을 덮어쓰지 않는다',async()=>{
  const g=gate(),db=[];const c=await ctx({srv:async q=>{await g.w;db.push(...q.save.flatMap(rowsOf));return{ok:true,rows:db};}}),p=await open(c);
  await p.click('#syncbtn');await p.fill('#pwin','x');await p.click('#pwok');
  /* 같은 창에서 직접 쓰면 알림이 오지 않으므로, 다른 창의 저장 알림이 늦게 오는 때와 같다 */
  await p.evaluate(([k,h])=>{const s=JSON.parse(localStorage.getItem(k));s.hist.push(h);localStorage.setItem(k,JSON.stringify(s));},[KEY,game('other',Date.now(),['가','나','다'])]);
  g.go();await synced(p);assert.deepEqual((await state(p)).hist.map(h=>h.id),['other']);
});
test('공유 기록: 서버에 닿지 못한 것과 인터넷이 끊긴 것을 구분해 알린다',async()=>{
  const c=await ctx({srv:()=>null}),p=await open(c);await login(p);assert.match(await p.textContent('#syncst'),/서버에 연결하지 못했/);
  await c.setOffline(true);await p.click('#syncbtn');await synced(p);assert.match(await p.textContent('#syncst'),/인터넷에 연결되지/);
});
test('켜 둔 채 날이 바뀌면 새 날짜, 새 게임이 되어 어제 기록을 고치지 않는다',async()=>{
  const c=await ctx(),p=await c.newPage();await p.clock.install({time:new Date('2026-12-29T23:00:00+09:00')});await p.goto('https://app.test/');
  await play(p);await p.click('#save');assert.match(await p.textContent('#gno'),/29일.*저장됨/);
  await p.clock.fastForward('09:00:00');assert.match(await p.textContent('#gno'),/30일 \(수\) · 1번째 게임$/);assert.equal(await p.locator('input[id^="f-"]').first().inputValue(),'');
  await p.clock.fastForward('24:00:00');assert.match(await p.textContent('#gno'),/31일/);assert.equal((await state(p)).hist.length,1);
});
test('이름을 고치다 앱이 꺼져 같은 이름이 남으면, 다시 열 때 명단을 열어 고치게 한다',async()=>{
  const c=await ctx(),p=await open(c);await p.click('#edopen');const i=p.locator('#el input');await i.nth(1).fill(await i.nth(0).inputValue());await p.reload();
  assert(await p.isVisible('#eds'));assert.match(await p.textContent('#toast'),/같은 이름/);
  await p.locator('#el input').nth(1).fill('새이름');await p.click('#edone');assert(await p.isHidden('#eds'));await p.reload();assert(await p.isHidden('#eds'));
});
test('오래된 브라우저(사파리 15.3, 크롬 91 이하)에서도 저장을 알리고 지난 기록을 보여 준다',async()=>{
  const c=await ctx();await c.addInitScript(()=>{delete Array.prototype.at;});const p=await open(c);await play(p);await p.click('#save');
  assert.match(await p.textContent('#toast'),/저장했어요/);await p.reload();assert.equal(await p.locator('details').count(),1);assert.deepEqual(p.errs,[]);
});
test('알림은 글자판에 가려지지 않는다',async()=>{
  for(const viewport of [{width:390,height:844},{width:844,height:390}]){
    const c=await ctx({viewport}),p=await open(c);await play(p);await p.evaluate(()=>document.documentElement.style.setProperty('--kb','200px'));
    await p.locator('input[id^="f-"]').first().fill('1.5');assert(await p.locator('#toast').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight-200),viewport.width+'');
  }
});
/* 다른 창이 저장한 것처럼, 창 b에서 저장 내용을 고쳐 쓴다 */
const writeFrom=(b,fn,arg)=>b.evaluate(([k,f,a])=>{const s=JSON.parse(localStorage.getItem(k));new Function('s','a','('+f+')(s,a)')(s,a);localStorage.setItem(k,JSON.stringify(s));},[KEY,String(fn),arg]);
test('다른 창이 게임을 받아 저장해도 치던 금액 칸과 명단은 그대로다',async()=>{
  const c=await ctx(),a=await open(c),b=await open(c),get=(s,g)=>s.hist.push(g),seen=n=>a.waitForFunction(n=>document.querySelectorAll('details').length===n,n);
  await play(a);const f=a.locator('input[id^="f-"]').first();await f.click();await a.keyboard.type('1');await writeFrom(b,get,game('g1',Date.now(),['가','나','다']));await seen(1);
  await a.keyboard.type('20');assert.equal(await f.inputValue(),'120');assert.equal((await state(a)).players.filter(p=>p.f==='120000').length,1);
  await a.click('#edopen');const n=a.locator('#'+await a.locator('#el input').first().getAttribute('id'));await n.fill('홍');await writeFrom(b,get,game('g2',Date.now(),['가','나','다']));await seen(2);
  await a.keyboard.type('길동');assert.equal(await n.inputValue(),'홍길동');
  await writeFrom(b,s=>s.players.push({id:'new',name:'새사람',on:false,b:'100000',f:''}));await a.waitForSelector('#n-new');await a.keyboard.type('A');assert.equal(await n.inputValue(),'홍길동A');
  await a.locator('#n-new').fill('홍길동A');await a.click('#edone');assert(await a.isVisible('#eds'));await a.locator('#n-new').fill('새사람');await a.click('#edone');assert(await a.isHidden('#eds'));assert.deepEqual(a.errs,[]);
});
test('물음 창이 떠 있는 사이 다른 창이 금액을 지우면, 입력을 지우거나 저장했다고 하지 않는다',async()=>{
  const c=await ctx(),a=await open(c),b=await open(c);await play(a,['150','100','60']);await a.click('#reset');assert(await a.isVisible('#dlg'));
  await writeFrom(b,s=>{s.players.filter(p=>p.on)[2].f='';});await a.waitForFunction(()=>document.querySelector('#st').textContent==='입력 중');
  if(await a.isVisible('#dlg'))await a.click('#dyes');
  assert.equal(await a.locator('input[id^="f-"]').first().inputValue(),'150');assert.doesNotMatch(await a.textContent('#toast'),/저장/);assert.equal((await state(a)).hist.length,0);
});
test('Claude에 올리는 사본: 공유 서버와 서비스 워커 없이 열리고, 저장도 된다',async()=>{
  const out=path.join(require('os').tmpdir(),`donggam-copy-${process.pid}.html`);require('child_process').execFileSync('node',[path.join(root,'tools/claude-copy.js'),out]);
  const copy=fs.readFileSync(out,'utf8');fs.unlinkSync(out);assert.doesNotMatch(copy,/script\.google|sw\.js|manifest\.webmanifest/);
  const c=await ctx(),p=await c.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));await c.route('https://app.test/',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:copy}));
  await p.goto('https://app.test/');await play(p);await p.click('#save');assert.equal((await state(p)).hist.length,1);assert(await p.isHidden('#sync'));assert.deepEqual(errs,[]);
});
test('서비스 워커: 인터넷이 끊겨도 앱이 열리고, 다른 앱의 보관함은 두고, 옛 보관함은 지운다',async()=>{
  let down=false;const type={'.html':'text/html; charset=utf-8','.js':'text/javascript','.png':'image/png'};
  const s=http.createServer((q,r)=>{
    if(down)return q.socket.destroy();
    if(q.url==='/other/'){r.setHeader('content-type','text/html');return r.end('x');}
    const u=q.url.replace('/app/','')||'index.html',f=u==='index.html'?file:u==='sw.js'?swFile:path.join(root,path.basename(u));
    if(!fs.existsSync(f)){r.statusCode=404;return r.end();}
    r.setHeader('content-type',type[path.extname(f)]||'application/manifest+json');r.end(fs.readFileSync(f));
  }).listen(0),o='http://localhost:'+s.address().port;
  try{
    const c=await browser.newContext(),p=await c.newPage();
    await p.goto(o+'/other/');await p.evaluate(async()=>{await caches.open('other-app');await caches.open('donggam-v1');});
    await p.goto(o+'/app/');await p.evaluate(async()=>{const r=await navigator.serviceWorker.ready;while(r.active.state!=='activated')await new Promise(f=>setTimeout(f,50));});
    const ks=await p.evaluate(()=>caches.keys());assert(ks.includes('other-app')&&!ks.includes('donggam-v1'),ks.join());
    await p.goto(o+'/app/icon-192.png');await p.waitForTimeout(200);down=true;
    const r=await p.goto(o+'/app/');assert.match(r.headers()['content-type'],/html/);assert(await p.locator('#save').count());
  }finally{s.closeAllConnections();s.close();}
});

(async()=>{
  browser=await chromium.launch();let bad=0;
  const run=async([name,fn])=>{try{await Promise.race([fn(),new Promise((_,f)=>setTimeout(()=>f(new Error('30초 안에 끝나지 않음')),30000).unref())]);console.log('통과  '+name);}catch(e){bad++;console.log('실패  '+name+'\n      '+String(e.message).split('\n').slice(0,3).join(' ').slice(0,200));}};
  for(let i=0;i<tests.length;i+=5)await Promise.all(tests.slice(i,i+5).map(run));
  await browser.close();console.log(`${tests.length}건 중 ${tests.length-bad}건 통과`);process.exit(bad?1:0);
})();
