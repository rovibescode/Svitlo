/* Сніг: лише коли у Львові справді сніжить. Сніжинки-кристали падають і налипають на верх карток і кнопок. */
(()=>{
if(window.__snow)return;window.__snow=1;
const RM=matchMedia('(prefers-reduced-motion: reduce)');
const FORCE=/[?&]snow=1\b/.test(location.search);
const SEL='.card,.chip,.btn:not(dialog .btn),.logo,.sync';
let isSnow=false,cv=null,ctx=null,W=0,H=0,DPR=1,flakes=[],sprites=[],raf=0,last=0,targets=[],tAt=0,caps=new WeakMap(),capList=new Set(),melting=false;

// Один кристал: шість променів з гілочками, трохи різні від сніжинки до сніжинки.
function rnd(a,b){return a+Math.random()*(b-a)}
function makeSprite(px,blur){
  const s=Math.ceil(px*1.5),c=document.createElement('canvas');c.width=c.height=s;const g=c.getContext('2d'),R=px/2;g.translate(s/2,s/2);
  const br=[[rnd(.3,.4),rnd(.25,.35)],[rnd(.5,.6),rnd(.2,.3)],[rnd(.7,.8),rnd(.12,.2)]],tip=Math.random()<.5,lw=Math.max(.8,px/22);
  const arm=()=>{g.beginPath();g.moveTo(0,0);g.lineTo(0,-R);for(const [p,l] of br){const y=-R*p,L=R*l;g.moveTo(0,y);g.lineTo(-L*.87,y-L*.5);g.moveTo(0,y);g.lineTo(L*.87,y-L*.5)}g.stroke();
    if(tip){g.beginPath();g.moveTo(0,-R*.92);g.lineTo(-R*.07,-R*.85);g.lineTo(0,-R*.78);g.lineTo(R*.07,-R*.85);g.closePath();g.fill()}};
  if(blur)g.filter=`blur(${blur}px)`;g.lineCap='round';
  // тонкий холодний контур, щоб сніжинку було видно і на світлому тлі
  g.strokeStyle='rgba(110,130,160,.55)';g.fillStyle='rgba(110,130,160,.55)';g.lineWidth=lw+1.4;
  for(let i=0;i<6;i++){arm();g.rotate(Math.PI/3)}
  g.strokeStyle='rgba(255,255,255,.97)';g.fillStyle='rgba(255,255,255,.97)';g.lineWidth=lw;
  for(let i=0;i<6;i++){arm();g.rotate(Math.PI/3)}
  g.beginPath();for(let i=0;i<6;i++){const a=i*Math.PI/3;g.lineTo(Math.sin(a)*R*.14,-Math.cos(a)*R*.14)}g.closePath();g.fill();
  return c}
function buildSprites(){sprites=[];for(let i=0;i<10;i++){const far=i<3;sprites.push({c:makeSprite(far?rnd(14,20):rnd(26,40),far?1.6:0),far})}}
function newFlake(top){const z=Math.random(),sp=z<.3?sprites[Math.floor(Math.random()*3)]:sprites[3+Math.floor(Math.random()*7)];
  const size=z<.3?rnd(4,7):rnd(9,16)+z*8;
  return {x:rnd(0,W),y:top?rnd(-H,0):rnd(0,H),z,sp,size,v:12+z*38,ph:rnd(0,6.28),sw:rnd(.4,1.2),rot:rnd(0,6.28),vr:rnd(-.6,.6),a:z<.3?.5:rnd(.75,1)}}
function resize(){DPR=Math.min(2,devicePixelRatio||1);W=innerWidth;H=innerHeight;cv.width=W*DPR;cv.height=H*DPR;ctx.setTransform(DPR,0,0,DPR,0,0);
  const n=Math.round(Math.min(90,Math.max(35,W*H/9000)));while(flakes.length<n)flakes.push(newFlake(false));flakes.length=n;tAt=0}
function refreshTargets(t){if(t-tAt<1500&&targets.length)return;tAt=t;targets=[...document.querySelectorAll(SEL)].filter(e=>e.offsetParent!==null&&!e.closest('dialog,#splash'))}
function capOf(el,w){let c=caps.get(el);const n=Math.max(4,Math.round(w/4));if(!c||c.b.length!==n){c={b:new Float32Array(n),el};caps.set(el,c)}capList.add(c);return c}
function ensure(){if(cv)return;cv=document.createElement('canvas');cv.setAttribute('aria-hidden','true');
  cv.style.cssText='position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:50';document.body.appendChild(cv);ctx=cv.getContext('2d');
  buildSprites();resize();addEventListener('resize',resize)}
function drawCap(c,r){const b=c.b,n=b.length,step=r.width/n,rad=Math.min(14,r.height/2,r.width/4);let any=0;for(let i=0;i<n;i++)if(b[i]>.25){any=1;break}if(!any)return;
  ctx.beginPath();ctx.moveTo(r.left+rad*.4,r.top+1);
  for(let i=0;i<n;i++){const x=r.left+(i+.5)*step,ed=Math.min(x-r.left,r.right-x),k=Math.min(1,ed/(rad+2)),h=(b[Math.max(0,i-1)]+b[i]*2+b[Math.min(n-1,i+1)])/4*k;ctx.lineTo(x,r.top+1-h)}
  ctx.lineTo(r.right-rad*.4,r.top+1);ctx.closePath();
  ctx.shadowColor='rgba(90,110,140,.35)';ctx.shadowBlur=3;ctx.shadowOffsetY=1;ctx.fillStyle='rgba(255,255,255,.96)';ctx.fill();ctx.shadowColor='transparent'}
function frame(t){raf=0;if(document.hidden)return;
  if(t-last<32){raf=requestAnimationFrame(frame);return}const dt=Math.min(.1,(t-last)/1000||.03);last=t;
  refreshTargets(t);ctx.clearRect(0,0,W,H);
  const rects=targets.map(e=>({e,r:e.getBoundingClientRect()})).filter(o=>o.r.bottom>0&&o.r.top<H&&o.r.width>20);
  // налиплий сніг
  let left=0;for(const o of rects){const c=capOf(o.e,o.r.width);if(melting)for(let i=0;i<c.b.length;i++)c.b[i]=Math.max(0,c.b[i]-dt*.12);drawCap(c,o.r);for(const v of c.b)if(v>.25){left=1;break}}
  // сніжинки
  for(const f of flakes){
    if(!melting||f.y<H+20){f.y+=f.v*dt;f.ph+=dt*f.sw;f.x+=Math.sin(f.ph)*f.sw*14*dt+6*dt;f.rot+=f.vr*dt}
    if(f.z>.45&&!melting){for(const o of rects){const r=o.r;if(f.x>r.left+4&&f.x<r.right-4&&f.y>=r.top-1&&f.y-f.v*dt<r.top-1){const c=capOf(o.e,r.width),i=Math.min(c.b.length-1,Math.floor((f.x-r.left)/r.width*c.b.length)),mx=Math.min(9,r.height/4);
        for(let d=-2;d<=2;d++){const j=i+d;if(j>=0&&j<c.b.length)c.b[j]=Math.min(mx,c.b[j]+f.size*.16*(1-Math.abs(d)*.25))}Object.assign(f,newFlake(true),{y:-20});break}}}
    if(f.y>H+20||f.x>W+20){if(melting){f.y=H+40;continue}Object.assign(f,newFlake(true),{y:rnd(-40,-10)})}
    const s=f.size,img=f.sp.c,k=s/(img.width/1.5);ctx.globalAlpha=f.a;ctx.save();ctx.translate(f.x,f.y);ctx.rotate(f.rot);ctx.drawImage(img,-img.width*k/2,-img.height*k/2,img.width*k,img.height*k);ctx.restore()}
  ctx.globalAlpha=1;
  if(melting&&!left&&flakes.every(f=>f.y>H)){ctx.clearRect(0,0,W,H);return}
  raf=requestAnimationFrame(frame)}
function start(){if(RM.matches)return;ensure();melting=!isSnow;if(!raf){last=0;raf=requestAnimationFrame(frame)}}
async function check(){
  let st=null;try{st=JSON.parse(localStorage.getItem('svitlo-wx')||'null')}catch(e){}
  if(FORCE)isSnow=true;
  else if(st&&Date.now()-st.at<20*60000)isSnow=!!st.snow;
  else{try{const r=await fetch('https://api.open-meteo.com/v1/forecast?latitude=49.84&longitude=24.03&current=weather_code,snowfall&timezone=Europe%2FKyiv');const j=await r.json();
      const c=j.current||{};isSnow=[71,73,75,77,85,86].includes(c.weather_code)||c.snowfall>0;try{localStorage.setItem('svitlo-wx',JSON.stringify({at:Date.now(),snow:isSnow}))}catch(e){}}catch(e){}}
  if(isSnow){if(cv&&melting)flakes.forEach(f=>Object.assign(f,newFlake(true)));start()}else if(cv){melting=true;start()}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&cv&&(isSnow||melting))start()});
check();setInterval(()=>{if(!document.hidden)check()},20*60000);
})();
