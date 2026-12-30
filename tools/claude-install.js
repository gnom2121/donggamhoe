/* Claude에 있는 「동감회」에만 들어가는 코드: PC 앱으로 설치하는 단추(#inst)와, 설치한 앱의 그림과 창 크기 */
(async()=>{
  try{
    for(let i=0;i<50&&!window.claude?.use;i++)await new Promise(r=>setTimeout(r,100));
    if(!window.claude?.use)return;
    const desktop=await window.claude.use("desktop");
    if(!desktop)return;
    if(desktop.app?.dock){
      const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');
      g.fillStyle='#1d4f91';g.fillRect(0,0,256,256);
      const ch=205,cw=160,x=(256-cw)/2,y=(256-ch)/2;
      g.fillStyle='#fff';g.beginPath();g.roundRect(x,y,cw,ch,16);g.fill();
      g.fillStyle='#1d4f91';g.font='bold 104px "Malgun Gothic","Apple SD Gothic Neo",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('동',128,134);
      g.fillStyle='#d21f3c';g.beginPath();g.arc(x+cw-18,y+18,9,0,7);g.fill();
      desktop.app.dock.setIcon(c.toDataURL('image/png')).catch(()=>{});
      desktop.window?.setOptions({width:460,height:880,minWidth:360,minHeight:560}).catch(()=>{});
      return;
    }
    const b=document.getElementById('inst');
    const offer=st=>{
      if(st==='opened'||st==='cancelled')return;
      const open=st==='installed'&&desktop.install.open;
      if(open||st==='available'){b.textContent=open?'PC 앱 열기':'PC 앱 설치';b.hidden=false;
        b.onclick=()=>desktop.install[open?'open':'request']().then(offer,()=>{});}
      else b.hidden=true;
    };
    offer(await desktop.install?.state());
  }catch(e){}
})();
