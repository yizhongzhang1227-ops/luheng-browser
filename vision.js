/* YOLOX-S in a local browser. Plain model assets are checked before any image inference.
   No service accepts images. Only fixed, same-origin static files are fetched. */
'use strict';
const BrowserVision=(()=>{
 const width=640,hash='c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063';
 let model=null,count=0,elapsed=0;
 const kinds={0:'person',1:'bike',2:'motor',3:'motor',5:'motor',7:'motor'};
 const clip=x=>Math.max(0,Math.min(1,x));
 const message=s=>{const node=document.querySelector('#busy span');if(node)node.textContent=s};
 async function prepare(){
   if(model)return model;
   model=(async()=>{
      if(!window.ort||!crypto.subtle)throw Error('请通过安全网址使用支持 WebAssembly 的现代浏览器');
      ort.env.wasm.numThreads=1;
      ort.env.wasm.wasmPaths=new URL('./',document.baseURI).href;
      message('首次载入公开检测模型 · 约 35 MB，图片不上传');
      let done=0;
      const parts=await Promise.all([0,1,2,3].map(async i=>{
         const resp=await fetch('./yolox-s.'+i+'.bin',{credentials:'omit'});
         if(!resp.ok)throw Error('模型文件加载失败，请稍后重试');
         const data=await resp.arrayBuffer();
         message('正在准备设备端识别 · 模型资源 '+(++done)+' / 4');return data;
      }));
      const buffer=await new Blob(parts).arrayBuffer();
      const actual=[...new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))].map(v=>v.toString(16).padStart(2,'0')).join('');
      if(actual!==hash)throw Error('模型校验不符，请重新载入页面');
      message('启动浏览器推理引擎 · WebAssembly');
      return await ort.InferenceSession.create(new Uint8Array(buffer),{executionProviders:['wasm'],graphOptimizationLevel:'all'});
   })().catch(e=>{model=null;throw e});
   return model;
 }
 function keep(rows){
   const accepted=[];
   for(const obj of rows.sort((a,b)=>b.score-a.score).slice(0,1600)){
      let [x,y,r,b]=obj.box,area=(r-x)*(b-y);
      if(accepted.some(main=>{
        if((obj.kind==='person')!==(main.kind==='person'))return false;
        let [l,t,u,v]=main.box,outer=(u-l)*(v-t);
        const overlap=Math.max(0,Math.min(u,r)-Math.max(l,x))*Math.max(0,Math.min(v,b)-Math.max(t,y));
        if(overlap>.5*(area+outer-overlap))return true;
        return main.kind==='motor'&&obj.kind==='motor'&&u-l>=.24&&outer>area&&Math.min(Math.abs(l-x),Math.abs(u-r))<.026&&overlap>.89*area&&Math.min(b-y,v-t)>.68*Math.max(b-y,v-t)
      }))continue;
      accepted.push(obj);if(accepted.length===300)break;
   }
   return accepted;
 }
 function decode(values,w,h){
   if(values.length!==8400*85)throw Error('模型输出形状不符');
   let offset=0,results=[];
   for(let step of [8,16,32]){
     let n=width/step;
     for(let y=0;y<n;y++)for(let x=0;x<n;x++,offset+=85){
       const presence=values[offset+4];
       if(presence<.12)continue;
       let cls=0;
       for(let j=1;j<80;j++)if(values[offset+5+j]>values[offset+5+cls])cls=j;
       let score=presence*values[offset+5+cls];
       if(!kinds[cls]||score<.12)continue;
       let cx=(values[offset]+x)*step/w,cy=(values[offset+1]+y)*step/h;
       if(cx<0||cy<0||cx>1||cy>1)continue;
       let dx=Math.exp(values[offset+2])*step/w/2,dy=Math.exp(values[offset+3])*step/h/2;
       const box=[clip(cx-dx),clip(cy-dy),clip(cx+dx),clip(cy+dy)];
       if(box[2]-box[0]>.003&&box[3]-box[1]>.003)results.push({kind:kinds[cls],coco:cls,score:+score.toFixed(4),box:box.map(v=>+v.toFixed(5))});
     }
   }
   return keep(results);
 }
 const c=document.createElement('canvas');c.width=c.height=width;
 const ctx=c.getContext('2d',{willReadFrequently:true});
 async function run(blob,signal){
   if(!blob.size||blob.size>16*1024*1024)throw Error('单张文件需在 16 MiB 以内');
   const raw=new Uint8Array(await blob.slice(0,12).arrayBuffer());
   if(!((raw[0]===255&&raw[1]===216)||(raw[0]===137&&raw[1]===80&&raw[2]===78)||(String.fromCharCode(...raw.slice(8,12))==='WEBP')))throw Error('请选择 JPEG、PNG 或 WebP 静态图');
   const engine=await prepare();if(signal.aborted)throw Error('已停止');
   message('YOLOX-S · 本地识别，图片不离开设备');
   const start=performance.now();const image=await createImageBitmap(blob),w=image.width,h=image.height;
   try{
    if(w*h>25000000||Math.max(w,h)>12000||Math.max(w/h,h/w)>8)throw Error('请缩小图像或调整宽高比');
    const a=Math.max(1,Math.round(w*width/Math.max(w,h))),b=Math.max(1,Math.round(h*width/Math.max(w,h)));
    ctx.fillStyle='#727272';ctx.fillRect(0,0,width,width);ctx.drawImage(image,0,0,a,b);
    const pixels=ctx.getImageData(0,0,width,width).data, n=width*width, arr=new Float32Array(n*3);
    for(let i=0;i<n;i++){arr[i]=pixels[4*i];arr[n+i]=pixels[4*i+1];arr[2*n+i]=pixels[4*i+2]}
    ctx.clearRect(0,0,width,width);
    const t=new ort.Tensor('float32',arr,[1,3,640,640]);
    const out=await engine.run({[engine.inputNames[0]]:t});
    const y=out[engine.outputNames[0]];const dets=decode(y.data,a,b);
    t.dispose();y.dispose();
    elapsed=+(performance.now()-start).toFixed(1);count++;
    return {w,h,dets,ms:elapsed,provider:'本地 WASM',mode:'flow',route:'browser-yolox',overBudget:elapsed>1000,limited:false}
   }finally{image.close()}
 }
 return {run,ready:prepare,status:()=>({count,elapsed,hash})}
})();
