'use strict';
const $=id=>document.getElementById(id), A=Road, G=RoadGeom, {labels}=A;
const pad=n=>String(n).padStart(2,'0'), esc=t=>String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const icons={
  car:'M3 16V10L6 5H18L21 10V16H3ZM3 10H21M6 13H8M16 13H18M5 16V19M19 16V19',
  bike:'M2 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M6 16L10 9H16L12 16H6M18 16L15 5H18M9 6H12M10 6L12 16',
  person:'M10 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M4 14L9 9H15L20 14M9 10L10 15L7 21M15 10L14 15L17 21',
  download:'M12 3V15M7 10L12 15L17 10M4 15V20H20V15',upload:'M12 16V4M7 9L12 4L17 9M4 15V20H20V15',
  tune:'M4 7H8M13 7H20M4 17H13M18 17H20M8 4V10H13V4ZM13 14V20H18V14Z',corners:'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15M9 12H15M12 9V15',
  eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  edit:'M4 20L9 19L21 7L17 3L5 15ZM14 6L18 10M13 21H21',play:'M7 4L20 12L7 20Z',pause:'M8 5V19M16 5V19',
  back:'M5 5V19M19 5L9 12L19 19Z',next:'M19 5V19M5 5L15 12L5 19Z',close:'M5 5L19 19M19 5L5 19',
  shield:'M12 2L21 6V11Q21 18 12 22Q3 18 3 11V6ZM8 12L11 15L16 9',
  warning:'M3 20H21L12 3ZM12 9V13M12 16V17'
};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
document.querySelectorAll('[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i));
let analysisMode='flow',synthetic=false;
let batch=[],analysis,at=0,source='',camera='',timed=false,dt=0,cfg={},stage=null,reviews={},activeEvent=null;
let playing=null,abort=null,show=true,stamp='',noticeTimer=null,taskId='',originalTime=null,loading=false;
const cvs=$('canvas'),ctx=cvs.getContext('2d');
const zname={red:'禁行区',walk:'步行区',line:'计数线',cal:'地面标定'};
const colors={red:'#ff8164',walk:'#55f0ba',line:'#ffcf43',cal:'#f6ffff',bike:'#4bf6b7',motor:'#62bcff',person:'#d8b4ff'};
const names={a:'双向车道',b:'骑行过街',sim:'穿行规则验证'};
const storageKey=key=>'luheng.web.'+key;
function defaults(key){return structuredClone(key==='upload'?A.DEFAULTS:key==='sim'?{...A.DEFAULTS,red:[[.55,.46],[.83,.46],[.83,.83],[.55,.83]],line:[[.43,.85],[.43,.46]]}:A.PRESET)}
function stored(key){
  try{
    const r=JSON.parse(localStorage.getItem(storageKey(key)));
    if(!r)return defaults(key);
    for(let k of ['red','walk','line','cal']){
      if(!r[k])continue;
      const p=k==='cal'?r[k].pts:r[k];
      if(!p.every(t=>t.length===2&&t.every(x=>Number.isFinite(x)&&x>=0&&x<=1)))throw Error();
      if(k==='line'?p.length!==2:!G.validPolygon(p))throw Error();
      if(k==='cal')r.cal=G.solveQuad(p,r.cal.w,r.cal.h);
    }
    return {...defaults(key),...r};
  }catch{return defaults(key)}
}
function toast(m){clearTimeout(noticeTimer);$('notice').textContent=m;$('notice').hidden=false;noticeTimer=setTimeout(()=>$('notice').hidden=true,3800)}
function stop(){clearInterval(playing);playing=null;$('play').innerHTML=icon('play')}
function modal(title,html,wide=false){
  stop();$('notice').hidden=true;$('dtitle').textContent=title;$('dialog').classList.toggle('wide',wide);
  $('body').innerHTML=html+'<div id="err" role="alert" class="err"></div>';
  if(!$('dialog').open)$('dialog').showModal();
  $('dialog').scrollTop=0;
}
const closeDialog=()=>$('dialog').close();
$('close').onclick=closeDialog;
function fail(m){if($('dialog').open)$('err').textContent=m;else toast(m)}
function discard(){return !Object.keys(reviews).length||confirm('本次复核结果还在页面内存中。更换资料或规则会清空复核状态，确认继续？')}
function saveConfig(newCfg){
  if(!discard())return;
  cfg=newCfg;
  let msg='已保存在本机浏览器，结果已按新规则重算';
  try{localStorage.setItem(storageKey(source),JSON.stringify(cfg))}catch{msg='浏览器未允许持久存储，仅本次生效'}
  reviews={};activeEvent=null;endDrawing();recalc();closeDialog();toast(msg);
}
// Long runs keep local File references, not thousands of decoded RGBA images.
const recentImages=[];
async function pixelsFor(f){
  if(!f||!f.file||f.img)return;
  if(!f.reading)f.reading=(async()=>{
    const url=URL.createObjectURL(f.file),img=new Image();
    try{img.src=url;await img.decode();f.img=img;recentImages.push(f);
      while(recentImages.length>9){const prior=recentImages.shift();if(prior!==f)prior.img=null}
    }finally{URL.revokeObjectURL(url);f.reading=null}
  })();
  await f.reading;
}
const detect=BrowserVision.run;
function busy(progress){
  $('busy').hidden=!loading;
  if(loading){
    $('busy').querySelector('progress').value=progress.done/progress.total;
    $('busy').querySelector('b').textContent='本机识别　'+progress.done+' / '+progress.total;
    $('busy').querySelector('span').textContent='YOLOX-S · 浏览器本机检测';
  }
  document.querySelectorAll('main button, main select, #export, #logs, #slider').forEach(el=>{if(el.id!=='abort')el.disabled=loading});
}
async function load(key,opt={}){
  if(loading)return;
  if(!discard()){$('demo').value=source;return}
  stop();closeDialog();endDrawing();loading=true;abort=new AbortController();
  let fresh=[],pixels=0,spacing=opt.dt??(key==='a'?1200:100),total=key==='a'?18:key==='b'?21:opt.files?.length||11;
  const mode=opt.mode||'flow',long=total>60;
  busy({done:0,total,mode});
  try{
    if(key==='sim')fresh=A.simulated();
    else for(let i=0;i<total;i++){
      const blob=key==='upload'?opt.files[i]:await createExample(key,i);
      let t=performance.now(),r=await detect(blob,abort.signal,mode);
      pixels+=r.w*r.h;
      if(!long&&pixels>120000000)throw Error('图组超过 1.2 亿总像素，请减少图片数量。');
      if(long&&r.w*r.h>2500000)throw Error('长序列单张限 250 万像素。');
      const rec={...r,file:blob,t:spacing*i/1000};
      if(!long||!i){
        const url=URL.createObjectURL(blob);rec.img=new Image();
        try{rec.img.src=url;await rec.img.decode()}finally{URL.revokeObjectURL(url)}
      }
      if(abort.signal.aborted)throw Error('已取消');
      rec.wall=performance.now()-t;fresh.push(rec);
      if(!long||i%5===0||i===total-1)busy({done:i+1,total,mode});
    }
    if(spacing>0&&fresh.length>1&&fresh.some(f=>Math.abs(f.w/f.h-fresh[0].w/fresh[0].h)>=.005))
       throw Error('纵横比不一致，不能作为同机位连续图。可选择独立图片模式。');
    source=key;camera=opt.camera||names[key];cfg=stored(key);$('layers').classList.remove('active');
    if(key==='upload'&&!opt.reuse)cfg={...cfg,red:null,walk:null,line:null,cal:null};
    recentImages.length=0;if(long)recentImages.push(fresh[0]);
    analysisMode=mode;synthetic=key!=='upload'||!!opt.synthetic;
    batch=fresh;dt=spacing;timed=!!spacing&&total>1;
    originalTime=opt.clock??null;
    stamp=new Date().toISOString();taskId='LH-'+Date.now().toString(36);
    reviews={};activeEvent=null;show=true;
    at=key==='a'?5:key==='b'?10:key==='sim'?6:0;
    $('name').innerHTML=esc(camera)+' <small>'+({a:'合成图组 A',b:'合成图组 B',sim:'合成坐标 · 非识别',upload:synthetic?'合成图像 · 实际推理':'本机导入'})[key]+'</small>';
    $('credit').textContent='全部图片留在浏览器　·　'+({a:'原创合成图片 · 实际推理',b:'原创合成图片 · 实际推理',sim:'人工构造入口坐标，仅验证规则，不参与识别精度统计',upload:synthetic?'原创合成图像实跑 · 不代表实地准确率':'本次图片仅留在页面内存中，可在判定设置中清空'})[key];
    $('status').textContent=key==='sim'?'规则演练':'浏览器本地';
    $('model').textContent=source==='sim'?'坐标演练 · 无图片检测':'设备端 · YOLOX-S [1, 2]';
    if(key==='upload'&&!cfg.red&&!cfg.walk)toast('点击画面上方的区域按钮，标出本机位范围');
  }catch(e){
    let msg=abort.signal.aborted?'已取消，未替换原图组':'第 '+(fresh.length+1)+' 张读取失败。'+e.message;
    toast(msg);if(!batch.length){$('meta').textContent=msg;$('status').textContent='等待导入'}
  }finally{
    loading=false;busy();$('demo').value=source||'a';recalc();
  }
}
$('abort').onclick=()=>abort?.abort();
$('demo').onchange=e=>load(e.target.value);
function recalc(){
  if(!batch.length){$('feed').innerHTML='<p class="empty">请选择图组或导入图片。</p>';return}
  analysis=A.process(batch,cfg,timed);$('slider').max=batch.length-1;
  $('pips').innerHTML=analysis.events.map(e=>`<i style="left:${e.i*100/Math.max(1,batch.length-1)}%"></i>`).join('');
  $('conf').textContent=source==='sim'?'规则演练':'模型分 ≥ '+cfg.score.toFixed(2);
  $('evn').textContent=analysis.events.length;$('logn').textContent=Object.keys(reviews).length;
  const flow=analysis.flow,active=analysis.valid&&cfg.line;
  $('total').textContent=active?flow.bike+flow.motor:'—';
  $('flowtext').innerHTML=active?`机动 ${flow.motor}　非机动 ${flow.bike}<br>正向 ${flow.pos}　反向 ${flow.neg}`:analysis.valid?'请绘制计数线':'需要带时间的连续图片';
  for(const key of ['prev','next','play','slider'])$(key).disabled=batch.length===1;
  update();feed();
}
function update(){
  if(!batch.length)return;
  const r=batch[at];
  const route=r.route;
  if(!r.sim){
    $('model').textContent=source==='sim'?'坐标演练 · 无图片检测':'设备端 · YOLOX-S [1, 2]';
    $('status').textContent='浏览器本地';
  }
  $('slider').value=at;
  for(const k of Object.keys(labels))$(k).textContent=analysis.series[at].count[k];
  $('time').innerHTML=pad(at+1)+' <small>/ '+pad(batch.length)+'</small>';
  $('tag').textContent=source==='sim'?'合成规则演练 · 无检测':analysis.valid?'相对时间　+'+r.t.toFixed(2)+' s':'独立图片　'+pad(at+1);
  $('speedTag').textContent=analysis.valid?(cfg.cal?'标定区域内估速':'未标定 · 仅图像位移'):'无时序 · 不判驶入或速度';
  $('meta').textContent=(analysis.valid?dt+' ms / 张':'独立图像')+'　·　'+r.w+' × '+r.h+'　·　'+(source==='sim'?'合成坐标':r.ms+' ms 本机分析'+(r.overBudget?' · 超过 1 秒':''));
  $('runtime').textContent=source==='sim'?'未运行模型':`${batch.filter(x=>x.ms<=1000).length}/${batch.length} 张在 1 秒内`;
  draw();
  document.querySelectorAll('#feed .evt').forEach(el=>el.classList.toggle('focus',+el.dataset.i===at));
}
function goto(i){if(!batch.length||stage||loading)return;activeEvent=null;at=(i+batch.length)%batch.length;update()}
$('prev').onclick=()=>{stop();goto(at-1)};$('next').onclick=()=>{stop();goto(at+1)};
$('slider').oninput=e=>{stop();goto(+e.target.value)};
$('play').onclick=()=>{
  if(playing)return stop();if(!batch.length||stage)return;
  if(at===batch.length-1)goto(0);
  $('play').innerHTML=icon('pause');playing=setInterval(()=>{goto(at+1);if(at===batch.length-1)stop()},520);
};
$('layers').onclick=()=>{show=!show;$('layers').classList.toggle('active',!show);draw()};
function paint(cx,index,selected=-1,preview=false){
  const f=batch[index];if(!f)return;
  const c=cx.canvas,w=c.width,h=c.height;
  const pt=p=>[p[0]*w,p[1]*h],unit=Math.max(12,w/62);
  cx.clearRect(0,0,w,h);
  if(!f.img&&f.file){
    cx.fillStyle='#152f33';cx.fillRect(0,0,w,h);
    pixelsFor(f).then(()=>{if(batch[index]===f&&at===index&&cx.canvas.isConnected)paint(cx,index,selected,preview)})
      .catch(()=>toast('图片已移走或无法读取，请重新导入本机图组'));
    return;
  }
  if(f.img)cx.drawImage(f.img,0,0,w,h);
  else{
    cx.fillStyle='#1d3941';cx.fillRect(0,0,w,h);
    cx.strokeStyle='#35515a';cx.lineWidth=1;
    for(let x=0;x<w;x+=56){cx.beginPath();cx.moveTo(x,0);cx.lineTo(x,h);cx.stroke()}
    for(let y=0;y<h;y+=56){cx.beginPath();cx.moveTo(0,y);cx.lineTo(w,y);cx.stroke()}
    cx.fillStyle='#caeadc';cx.font='600 37px sans-serif';cx.fillText('快速穿行  /  规则演练',58,143);
    cx.font='22px sans-serif';cx.fillText('合成坐标，图片检测模型未参与。逐张观察单车与两侧行人的距离。',58,189);
  }
  if(!show&&!preview&&!stage)return;
  const occupied=[];
  const label=(x,y,txt,fill,text='#102d31',size=unit)=>{
    cx.font='600 '+size+'px -apple-system, sans-serif';
    let lw=cx.measureText(txt).width+18;
    x=Math.max(0,Math.min(w-lw,x));y=Math.max(0,Math.min(h-size-10,y));
    const top=y,step=size+12;
    for(let i=0;i<8;i++){
      if(!occupied.some(([l,t,r,b])=>x<r&&x+lw>l&&y<b&&y+step>t))break;
      y=top-step*(i+1)>=0?top-step*(i+1):Math.min(h-step,top+step*(i+1));
    }
    occupied.push([x,y,x+lw,y+step]);
    cx.fillStyle=fill;cx.beginPath();cx.roundRect(x,y,lw,size+9,5);cx.fill();
    cx.fillStyle=text;cx.textBaseline='top';cx.fillText(txt,x+9,y+4);
  };
  const path=(list,color,fill=false,dash=[],width=3)=>{
    if(!list?.length)return;
    cx.beginPath();cx.moveTo(...pt(list[0]));list.slice(1).forEach(p=>cx.lineTo(...pt(p)));
    if(fill){cx.closePath();cx.fillStyle=color+'26';cx.fill()}
    cx.strokeStyle=color;cx.lineWidth=width;cx.setLineDash(dash);cx.stroke();cx.setLineDash([]);
  };
  const dot=(p,color,size=5)=>{cx.beginPath();cx.arc(...pt(p),size,0,Math.PI*2);cx.fillStyle=color;cx.fill();cx.strokeStyle='#133238';cx.lineWidth=1.6;cx.stroke()};
  for(const k of ['walk','red','cal','line']){
    let poly=k==='cal'?cfg.cal?.pts:cfg[k];
    if(!poly||stage?.key===k)continue;
    path(poly,colors[k],k!=='line',k==='line'?[16,7]:[10,6],k==='line'?4:3);
    if(k==='line'){
      poly.forEach(p=>dot(p,colors[k],7));
      let [a,b]=poly.map(pt),ang=Math.atan2(b[1]-a[1],b[0]-a[0])+Math.PI/2;
      cx.save();cx.translate((a[0]+b[0])/2,(a[1]+b[1])/2);cx.rotate(ang);cx.beginPath();
      cx.moveTo(-15,0);cx.lineTo(22,0);cx.lineTo(12,-9);cx.moveTo(22,0);cx.lineTo(12,9);cx.strokeStyle=colors.line;cx.lineWidth=4;cx.stroke();cx.restore();
    }else{
      let [x,y]=pt(poly[0]);label(x,y-unit-12,zname[k],colors[k],'#172e31',unit*.86);
    }
  }
  const objects=analysis.series[index].objects.slice().sort((a,b)=>(a.kind!=='person')-(b.kind!=='person')+(a.idx===selected?3:0)-(b.idx===selected?3:0));
  for(const o of objects){
    const [l,t,r,b]=o.box,x=l*w,y=t*h,m=(r-l)*w,n=(b-t)*h;
    const col=colors[o.kind],em=o.idx===selected;
    const veh=o.kind!=='person';
    if(o.trail?.length>1)path(o.trail,col,false,[],3);
    cx.save();cx.strokeStyle=col;cx.lineWidth=em?5:veh?3:2;cx.globalAlpha=em||veh?1:.85;
    if(em){cx.strokeStyle='#fff';cx.lineWidth=10;cx.strokeRect(x-4,y-4,m+8,n+8);cx.strokeStyle=col;cx.lineWidth=5}
    if(veh||em||f.sim)cx.strokeRect(x,y,m,n);
    else{
      const z=Math.min(21,m*.35,n*.2);cx.beginPath();
      for(const [xx,yy,dx,dy] of [[x,y,1,1],[x+m,y,-1,1],[x,y+n,1,-1],[x+m,y+n,-1,-1]]){
        cx.moveTo(xx+dx*z,yy);cx.lineTo(xx,yy);cx.lineTo(xx,yy+dy*z);
      }
      cx.stroke();
    }
    cx.restore();
    if(veh||em){
      const conf=f.sim?'演练':o.override?'已改类':o.score.toFixed(3);
      label(x,y-unit-10,labels[o.kind]+' '+conf,col,'#10252a',unit*.94);
      dot([o.x,o.y],col,6);
    }
    if(f.sim&&!veh){cx.fillStyle='#d8b4ff';cx.font='22px sans-serif';cx.fillText('人',x+9,y+32)}
  }
  if(stage&&!preview){
    path(stage.points,colors[stage.key],stage.key!=='line'&&stage.points.length>2,[9,5],4);
    stage.points.forEach((p,i)=>{dot(p,colors[stage.key],9);const [x,y]=pt(p);label(x+7,y+4,String(i+1),colors[stage.key])});
  }
}
function draw(){
  const f=batch[at];if(!f||!analysis)return;
  const ratio=f.w/f.h;
  cvs.width=ratio>1?1440:Math.max(1,Math.round(1280*ratio));cvs.height=Math.round(cvs.width/ratio);
  cvs.style.aspectRatio=String(ratio);cvs.style.maxHeight='min(70vh, 850px)';cvs.style.objectFit='contain';
  paint(ctx,at,activeEvent?.idx??-1);
}
function pointFrom(e){
  const b=cvs.getBoundingClientRect(),s=Math.min(b.width/cvs.width,b.height/cvs.height);
  return [((e.clientX-b.x-b.width/2)/(s*cvs.width))+.5,((e.clientY-b.y-b.height/2)/(s*cvs.height))+.5];
}
cvs.onclick=e=>{
  if(!batch.length||loading)return;
  const p=pointFrom(e);if(p.some(v=>v<0||v>1))return;
  if(stage){
    const limit={line:2,cal:4}[stage.key]||24;
    if(stage.points.length>=limit)return toast('点位已满，请保存或撤回一点');
    stage.points.push(p);drawHint();draw();return;
  }
  const hit=analysis.series[at].objects.filter(o=>o.box[0]<=p[0]&&p[0]<=o.box[2]&&o.box[1]<=p[1]&&p[1]<=o.box[3]).sort((a,b)=>a.w*a.h-b.w*b.h)[0];
  if(hit)correct(hit.idx);else toast('点击目标框可校正类别，点击上方工具可绘制区域');
};

function drawHint(){
  const {key,points}=stage;
  $('hint').textContent=zname[key]+' · '+({line:'依次点起止两点。箭头指向为正向。',cal:'依次点地面矩形的左上、右上、右下、左下四角。'}[key]||'沿边界点选至少三个顶点，保存时自动闭合。')+' 已选 '+points.length+' 点';
  $('undo').disabled=!points.length;
}
function endDrawing(){
  stage=null;$('drawbar').hidden=true;cvs.style.cursor='pointer';
  document.querySelectorAll('[data-d]').forEach(b=>b.classList.remove('active'));
  if(batch.length){for(let k of ['slider','prev','next','play'])$(k).disabled=batch.length===1;draw()}
}
document.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{
  if(!batch.length)return;
  stop();endDrawing();show=true;activeEvent=null;
  stage={key:b.dataset.d,points:[]};b.classList.add('active');cvs.style.cursor='crosshair';
  for(let k of ['slider','prev','next','play'])$(k).disabled=true;
  $('drawbar').hidden=false;drawHint();draw();
});
$('cancel').onclick=endDrawing;$('undo').onclick=()=>{stage.points.pop();drawHint();draw()};
$('clearzone').onclick=()=>saveConfig({...cfg,[stage.key]:null});
$('save').onclick=()=>{
  const {key,points}=stage;if(key==='line'){
    if(points.length!==2||G.norm(...points)<.04)return toast('请画出两个相距足够远的点');
  }else if(!G.validPolygon(points))return toast('边界过小、交叉或顶点不足，请重新选择');
  if(key==='cal'){
    if(points.length!==4||!G.solveQuad(points,1,1))return toast('请选择凸四边形的四个角');
    modal('地面标定',`<p>填写实测的地面矩形尺寸。仅该矩形内、同一固定视角下的连续轨迹可换算为估计速度。</p><div class="pair"><label>点 1 → 2 宽度（米）<input type="number" id="mw" min=".1" step=".1"></label><label>点 2 → 3 深度（米）<input type="number" id="mh" min=".1" step=".1"></label></div><div class="dfoot"><button class="main" id="calSave">保存标定</button></div>`);
    $('calSave').onclick=()=>{
      const w=+$('mw').value,h=+$('mh').value;
      if(!(w>=.1&&w<=500&&h>=.1&&h<=500))return fail('请填写 0.1 至 500 米内的尺寸');
      saveConfig({...cfg,cal:G.solveQuad(points,w,h)});
    };return;
  }
  saveConfig({...cfg,[key]:points});
};
function importBox(){
  modal('导入本机图片',`<p class="note">仅使用获许可的公开数据、合成图或经本人同意的自摄图片。禁止真实监控、视频和身份比对。图片仅在本机处理。</p>
  <label>静态图 1–60 张，连续图片可选至 3601 张<input type="file" id="files" multiple accept="image/jpeg,image/png,image/webp"></label>
  <div class="muted" id="order">按文件名自然排序。支持 JPEG、PNG、WebP。</div>
  <div class="pair"><label>观察位置（勿填个人信息）<input id="cam" maxlength="32" value="本机点位 01"></label>
  <label>图片关系<select id="mode"><option value="single">单张或无时序图</option><option value="seq">固定机位等间隔序列</option></select></label></div>
  <p class="muted">浏览器调用 YOLOX-S [1, 2]。文件只在本机内存中解码，长组分析耗时视设备而定。</p>
  <div id="timeRow" hidden><div class="pair"><label>实际拍摄间隔（毫秒）<input type="number" id="dt" min="25" max="1200" placeholder="例如 100"></label>
  <label>首张时间（选填，本机时区）<input id="clock" type="datetime-local" step="1"></label></div>
  <p>只选同一机位、无缺帧、同一比例的图片。没有可靠时间时请用独立图片模式，不能判定速度、驶入方向或车次。</p></div>
  <label><input type="checkbox" id="synthetic"> 这是合成图片，导出时标注为模拟数据</label>
  <label><input type="checkbox" id="reuse"> 这是相同机位，沿用上次保存的自有区域、标定和计数线</label>
  <label><input type="checkbox" id="consent"> 我确认素材符合以上要求，已知换组会清空本轮复核。</label>
  <div class="dfoot"><button class="main" id="start">开始本机分析</button></div>`);
  const sorted=()=>Array.from($('files').files).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
  $('files').onchange=()=>{let f=sorted();$('order').textContent=f.length?'共 '+f.length+' 张 · '+f[0].name+' → '+f.at(-1).name:'未选择图片'};
  $('mode').onchange=()=>$('timeRow').hidden=$('mode').value!=='seq';
  $('start').onclick=()=>{
    let files=sorted(),seq=$('mode').value==='seq',delta=seq?+$('dt').value:0;
    const mode='flow';
    if(files.length<1||files.length>(seq?3601:60))return fail('独立图片最多 60 张，连续图上限 3601 张。');
    if(files.reduce((n,f)=>n+f.size,0)>(files.length>60?1536:192)*1024**2)return fail('短图组合计限 192 MiB，长组 1536 MiB。');
    if(!files.every(f=>/\.(jpg|jpeg|png|webp)$/i.test(f.name)))return fail('只接受 JPG、PNG 或 WebP 静态图片');
    if(seq&&(files.length<2||!(delta>=25&&delta<=1200)))return fail('时序模式需要至少两张图，实际间隔 25–1200 毫秒。');
    if(!$('consent').checked)return fail('请先确认素材授权和隐私要求。');
    const clock=seq&&$('clock').value?new Date($('clock').value).getTime():null;
    if(clock!==null&&!Number.isFinite(clock))return fail('请填写有效的首张本地时间。');
    load('upload',{files,mode,synthetic:$('synthetic').checked,dt:delta,clock,camera:$('cam').value.trim()||'本机点位 01',reuse:$('reuse').checked});
  };
}
$('import').onclick=importBox;
$('settings').onclick=()=>{
  if(!batch.length)return;
  modal('判定设置',`<p class="note">当前配置适用于${source==='upload'?'自有机位':'此演示组'}。只把绘制坐标和阈值保存在本机浏览器，刷新后需重新导入个人图片。</p>
  <label>最低模型分（0.12–0.95）<input type="number" min="0.12" max="0.95" step="0.01" id="score" value="${cfg.score.toFixed(2)}"></label>
  <div class="pair"><label>未标定快移（% 画宽/秒）<input type="number" id="rel" value="${cfg.relative}"></label>
  <label>标定内快速穿行（km/h）<input type="number" id="km" value="${cfg.kmh}"></label></div>
  <p>当前${cfg.cal?`标定 ${cfg.cal.w} × ${cfg.cal.h} 米`:'未标定'}。非机动车至少连续关联 3 张、跨度约 0.15 秒以上，附近至少有两名行人候选，且达到阈值才提示。没有标定时只比较图像位移。</p>
  <p class="warn note">阈值是演示参数，不代表法定限速。变更规则将重算本组结果，已校正的类别保留，复核状态重置。</p>
  <div class="dfoot"><button id="wipe">清空当前图组</button><button id="reset">恢复默认配置</button><button id="apply" class="main">保存并重算</button></div>`);
  $('apply').onclick=()=>{
    const score=+$('score').value,relative=+$('rel').value,kmh=+$('km').value;
    if(!(score>=.12&&score<=.95&&relative>=1&&relative<=300&&kmh>=1&&kmh<=180))return fail('模型分 0.12–0.95，位移 1–300，估计速度 1–180');
    saveConfig({...cfg,score,relative,kmh});
  };
  $('reset').onclick=()=>saveConfig(defaults(source));
  $('wipe').onclick=()=>{if(discard())location.reload()};
};
async function correct(idx){
  endDrawing();
  if(!batch.length||source==='sim')return toast('演练坐标固定，可换到合成图组校正');
  const f=batch[at];stop();
  try{await pixelsFor(f)}catch{return toast('无法读取本机图片')}
  if(f!==batch[at])return;
  const dets=batch[at].dets;
  if(!dets.length)return toast('这张图无候选框');
  const first=idx??dets.findIndex(d=>d.kind!=='person');
  modal('人工校正 · 第 '+pad(at+1)+' 张',`<canvas id="preview" class="preview"></canvas>
    <label>选取目标<select id="choice">${dets.map((d,i)=>`<option value="${i}" ${first===i?'selected':''}>${pad(i+1)}　${labels[d.kind]} · 模型分 ${d.score.toFixed(3)} ${d.excluded?'（已排除）':d.override?'改为 '+labels[d.override]:''}</option>`).join('')}</select></label>
    <label>复核结论<select id="mod"><option value="">沿用原始检测</option><option value="motor">机动车</option><option value="bike">非机动车</option><option value="person">行人候选</option><option value="drop">排除误检</option></select></label>
    <p>白框为所选候选。模型无法稳定区分电动自行车与摩托车。修改仅作用于当前图片，会重新关联整组轨迹。低于阈值的目标也可手动保留。</p>
    <div class="dfoot"><button id="change" class="main">应用校正</button></div>`);
  $('choice').onchange=()=>{
    const n=+$('choice').value,d=dets[n];$('mod').value=d.excluded?'drop':d.override||'';
    const pv=$('preview');pv.width=cvs.width;pv.height=cvs.height;
    const pc=pv.getContext('2d');pc.drawImage(batch[at].img,0,0,pv.width,pv.height);
    pc.strokeStyle='#fff';pc.lineWidth=5;pc.shadowColor='#111';pc.shadowBlur=8;
    const [l,t,r,b]=d.box;pc.strokeRect(l*pv.width,t*pv.height,(r-l)*pv.width,(b-t)*pv.height);
  };$('choice').onchange();
  $('change').onclick=()=>{
    if(!discard())return;
    const d=dets[+$('choice').value],val=$('mod').value;
    d.excluded=val==='drop';d.override=d.excluded?null:val||null;
    reviews={};activeEvent=null;closeDialog();recalc();toast('已校正当前目标并更新统计');
  };
}
$('edit').onclick=()=>correct();
function evhtml(e,index){
  const state=reviews[e.id]?.status||'待复核';
  return `<button class="evt ${e.i===at?'focus':''}" data-i="${e.i}" data-ev="${index}"><i class="eicon ${e.type.split('-')[0]}">${icon(e.kind==='bike'?'bike':'car')}</i>
  <span><b>${e.summary}</b><small>第 ${pad(e.i+1)} 张　${analysis.valid?'+'+e.t.toFixed(2)+' s':''}　${source==='sim'?'演练':batch[e.i].dets[e.idx]?.override?'人工改类':'模型分 '+e.score.toFixed(3)}</small></span><i class="eState ${state!=='待复核'?'reviewed':''}">${state}</i></button>`;
}
function connectEvents(el){el.querySelectorAll('[data-ev]').forEach(b=>b.onclick=()=>detail(analysis.events[+b.dataset.ev]))}
function feed(){
  let items=analysis.events.map((e,i)=>[e,i]).sort((a,b)=>Number(!!reviews[a[0].id])-Number(!!reviews[b[0].id])||b[0].i-a[0].i);
  $('feed').innerHTML=items.slice(0,5).map(([e,i])=>evhtml(e,i)).join('')||'<div class="empty">'+(cfg.red||cfg.walk?'未产生区域或快移提示，请复核漏检。':'在画面上绘制禁行区或步行区，保存后自动复算。')+'</div>';
  connectEvents($('feed'));
}
function logs(){
  if(!batch.length)return toast('请先载入图片');
  modal('本次复核记录',`<p class="note">${esc(camera)}　·　共 ${analysis.events.length} 条提示，已核 ${Object.keys(reviews).length} 条。刷新或更换数据前请先导出。</p>
  <div id="fullfeed">${analysis.events.map(evhtml).join('')||'暂无提示。'}</div>
  <div class="dfoot"><button id="down" class="main">导出记录</button></div>`);
  connectEvents($('fullfeed'));$('down').onclick=exportBox;
}
$('logs').onclick=$('all').onclick=logs;
function detail(e){
  endDrawing();at=e.i;activeEvent=e;show=true;update();
  modal(e.summary+' · 提示',`<canvas id="preview" class="preview"></canvas>
  <p class="caption">第 ${pad(e.i+1)} 张　${analysis.valid?'+'+e.t.toFixed(2)+' s':''}　${source==='sim'?'合成坐标':batch[e.i].dets[e.idx]?.override?'人工改类':'模型分 '+e.score.toFixed(3)}　${e.speed?'位移 '+e.speed.value.toFixed(1)+' '+e.speed.unit:''}</p>
  <p>${e.why} 本条为辅助提示，需人工判断。</p>
  <p class="muted">当前状态　${reviews[e.id]?.status||'待复核'}　${reviews[e.id]?esc(new Date(reviews[e.id].at).toLocaleString()):''}</p>
  <div class="dfoot"><button id="loc">查看前后图</button><button id="fp">标为误报</button><button id="ok" class="main">确认已复核</button></div>`,true);
  const p=$('preview');p.width=cvs.width;p.height=cvs.height;
  paint(p.getContext('2d'),at,e.idx,true);
  $('loc').onclick=closeDialog;
  function review(status){
    reviews[e.id]={status,at:new Date().toISOString()};closeDialog();$('logn').textContent=Object.keys(reviews).length;feed();toast('已标记「'+status+'」，导出可保留结果');
  }
  $('fp').onclick=()=>review('误报');$('ok').onclick=()=>review('已复核');
}
function exportBox(){
  if(!batch.length)return toast('请先分析图片');
  modal('导出到本机',`<p>生成通用 JSON 提示数组。仅含点位、时间、类别、说明及复核状态，不含原图。不自动发送或共享。</p>
  <p class="note">${originalTime!==null?'时间依据为填写的首图时间和拍摄间隔。':'未填实际拍摄时间，time 为本组生成时间，offsetSeconds 为相对秒数。'}${synthetic?' 所有条目均标记为模拟数据。':''}</p>
  <div class="dfoot"><button id="data">车流与校正明细</button><button id="json" class="main">导出 ${analysis.events.length} 条提示</button></div>`);
  const out=analysis.events.map(e=>({id:taskId+'-'+e.id,source:'luheng-web',time:originalTime!==null?new Date(originalTime+1000*e.t).toISOString():stamp,
    timeBasis:originalTime!==null?'capture':'analysis',camera,type:e.type,summary:e.summary+'（需人工复核）',reason:e.why,
    frame:e.i+1,offsetSeconds:analysis.valid?+e.t.toFixed(3):null,score:source==='sim'||batch[e.i].dets[e.idx]?.override?null:e.score,corrected:!!batch[e.i].dets[e.idx]?.override,
    speed:e.speed||null,review:reviews[e.id]||{status:'待复核'},dataSource:source,simulated:synthetic,inference:source==='sim'?'none':batch[e.i].route,limited:!!batch[e.i].limited,reviewOnly:true}));
  $('json').onclick=()=>download(out,'events');
  $('data').onclick=()=>download({source:'luheng-web',camera,stamp,simulated:synthetic,inference:source==='sim'?'none':analysisMode,timeIntervalMs:timed?dt:null,dataSource:source,configuration:cfg,flow:analysis.valid&&cfg.line?analysis.flow:null,
    frames:analysis.series.map((z,i)=>({frame:i+1,count:z.count,ms:batch[i].ms,route:batch[i].route,limited:!!batch[i].limited,edits:batch[i].dets.map((d,j)=>({candidate:j+1,from:d.kind,to:d.excluded?'excluded':d.override})).filter(q=>q.to)})),events:out},'flow');
}
function download(data,type){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=taskId+'-'+type+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);closeDialog();
}
$('export').onclick=exportBox;
$('home').onclick=()=>{closeDialog();scrollTo({top:0,behavior:'smooth'})};
$('localState').onclick=()=>{
 const s=BrowserVision.status();
 modal('设备端推理状态',`<p class="note">浏览器 WebAssembly · 图片不发送至网络</p>
 <p>实际处理图片　<b>${s.count}</b> 张</p><p>上一张用时　<b>${s.elapsed} ms</b></p>
 <p>模型　OpenCV Zoo YOLOX-S 2022nov</p><p>执行引擎　ONNX Runtime Web 1.22.0</p>
 <p>权重 SHA-256</p><code>${s.hash}</code><p>重新载入后计数清零。本机存储保留区划和参数，复核结果请先导出。</p>`);
};
$('info').onclick=$('model').onclick=()=>modal('模型与使用范围',`
<p class="note">路衡 Web 1.0　·　浏览器本地识别<br>只用获许可的图片或原创模拟图。禁止真实监控图片、人脸和身份比对。所有提示由人复核。</p>
<h3>01　图片识别 [1, 2]</h3><p>本网站用 OpenCV Zoo YOLOX-S 2022nov，输入 640 × 640 RGB，配合 ONNX Runtime Web 1.22.0 [3]。首次使用需加载约 47 MB 的模型和运行文件。图像、修改和识别结果不上传。换图与刷新会清除当前批次，请先导出。</p>
<p>自行车用作非机动车外观代理，摩托车归机动车。骑手、微小或遮挡目标可能误判。浏览器版为单模型，不沿用其他软件版本的精度或速度结果。</p>
<h3>02　计数与提示 [4]</h3><p>画出计数线后按方向核算车次。车辆框底中点从区外到区内才报驶入，首次出现就在区域内单列占用。至少三个连续观测点并有附近行人候选时才提示非机动车快移。已标定地面时以估计速度核对，缺标定则只按相对位移提示。</p>
<p>合成图组 A 和 B 在浏览器绘制后逐张运行检测器，地面示意宽 20 米、深 12 米。坐标演练仅测试规则。单张图片不推断速度或方向。</p>
<h3>03　来源与许可</h3>
<p>[1] Ge 等，<a href="https://arxiv.org/abs/2107.08430v2" target="_blank" rel="noreferrer">YOLOX</a>，2021。</p>
<p>[2] <a href="https://huggingface.co/opencv/object_detection_yolox" target="_blank" rel="noreferrer">OpenCV Zoo 官方模型卡</a> · object_detection_yolox_2022nov.onnx，Apache-2.0。哈希见设备状态。</p>
<p>[3] <a href="https://github.com/microsoft/onnxruntime" target="_blank" rel="noreferrer">Microsoft ONNX Runtime</a>，MIT。</p>
<p>[4] 几何和越线功能改自 Chaochi 5.2.0 及 Kestrel，MIT。详见项目许可证。开发辅助使用 OpenAI Codex。</p>`,true);
document.addEventListener('keydown',e=>{
  if(loading||$('dialog').open||['SELECT','INPUT','BUTTON'].includes(e.target.tagName))return;
  if(e.key==='Escape'&&stage)endDrawing();
  if(e.key==='ArrowRight'){stop();goto(at+1)}
  if(e.key==='ArrowLeft'){stop();goto(at-1)}
});
load('a');
