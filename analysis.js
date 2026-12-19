/* Roadscale 1.0. No persistent identities. Tracks live for one consecutive batch only. */
(function (scope) {
  'use strict';
  const G=scope.RoadGeom || require('./geometry.js');
  // Input is specified at millisecond resolution. Round deltas, not timestamps,
  // so a legal 1200 ms gap never splits a track due to a binary float ULP.
  const gapMS=(t,t0)=>Math.round((t-t0)*1000);
  const labels={person:'行人',bike:'非机动车',motor:'机动车'};
  const DEFAULTS={score:.35,relative:16,kmh:18,red:null,walk:null,line:null,cal:null};
  const PRESET={
    ...DEFAULTS,
    red:[[.57,.702],[.84,.702],[.84,.902],[.57,.902]],
    walk:[[.36,.60],[.68,.60],[.68,.88],[.36,.88]],
    line:[[.5,.937],[.5,.48]],
    cal:G.solveQuad([[0,1/3],[1,1/3],[1,1],[0,1]],20,12)
  };
  const floorPoint=d=>[(d.box[0]+d.box[2])/2,d.box[3]];
  function object(d,i){
    const [x,y]=floorPoint(d);
    return {...d,idx:i,x,y,w:d.box[2]-d.box[0],h:y-d.box[1]};
  }
  function match(tracks,vehicles,time,aspect) {
    const edges=[],matched=new Map(),used=new Set();
    for(const tr of tracks){
      const dt=time-tr.at;
      if(!(dt>0&&gapMS(time,tr.at)<=1200))continue;
      const prev=tr.o;
      for(const v of vehicles){
        if(prev.kind!==v.kind)continue;
        const ratio=Math.max(v.h/prev.h,prev.h/v.h);
        if(ratio>2.6)continue;
        const xt=prev.x+tr.dx*dt, yt=prev.y+tr.dy*dt;
        const err=Math.hypot(xt-v.x,(yt-v.y)/aspect);
        const dy=Math.abs(v.y-prev.y);
        const gate=Math.min(.245,Math.max(.047,.36*(v.w+prev.w)+Math.min(dt,.4)*.34));
        if(err>gate||dy>Math.max(.075,.65*(v.h+prev.h)))continue;
        edges.push([err+.025*Math.log(ratio)+.035*Math.abs(v.w-prev.w)+.04*(tr.missed||0),tr,v]);
      }
    }
    edges.sort((a,b)=>a[0]-b[0]);
    for(const [,tr,v] of edges)if(!used.has(tr)&&!matched.has(v)){matched.set(v,tr);used.add(tr)}
    return matched;
  }
  function nearPeople(vehicle,people,aspect,cal){
    // The rider normally ends near the wheel axis. A standing pedestrian can
    // overlap the upper part of the box without riding. Use the ground plane
    // for both feet where available, never a face or appearance embedding.
    const v=cal&&G.mapGround([vehicle.x,vehicle.y],cal);
    return people.filter(p=>{
      const rider=Math.abs(p.x-vehicle.x)<vehicle.w*.34 &&
        p.y>vehicle.y-vehicle.h*.55 && p.y<vehicle.y+Math.max(.012,.13*vehicle.h);
      if(rider)return false;
      const foot=v&&G.mapGround([p.x,p.y],cal);
      return foot?G.norm(foot,v)<3.25:Math.hypot(p.x-vehicle.x,(p.y-vehicle.y)/aspect)<.122;
    }).length;
  }
  function speed(tr,aspect,cal){
    const history=tr.history;
    const end=history.at(-1);
    let recent=history.filter(p=>gapMS(end.t,p.t)<=1300);
    // Sparse input still needs three consecutive samples. Allow at most two
    // source intervals (2400 ms), without relaxing the 1.2 s association gate.
    if(recent.length<3&&history.length>=3){
      const tail=history.slice(-3);
      if(tail[2].frame-tail[0].frame===2 && gapMS(end.t,tail[0].t)<=2400)recent=tail;
    }
    if(recent.length<3)return null;
    const start=recent[0],dt=end.t-start.t;
    if(dt<.149)return null;
    if(cal){
      let ground=recent.map(p=>G.mapGround(p.pt,cal));
      if(ground.every(Boolean))return {value:G.norm(ground[0],ground.at(-1))*3.6/dt,unit:'km/h'};
    }
    return {value:Math.hypot(end.pt[0]-start.pt[0],(end.pt[1]-start.pt[1])/aspect)*100/dt,unit:'% 画宽/秒'};
  }
  function process(frames,settings={},timed=true){
    const s={...DEFAULTS,...settings};
    const events=[],series=[],flow={motor:0,bike:0,pos:0,neg:0};
    let tracks=[],next=0,last=-Infinity;
    const valid=timed && frames.length>1 && frames.every((f,i)=>Number.isFinite(f.t)&&(!i||f.t>frames[i-1].t)&&
        Math.abs(f.w/f.h-frames[0].w/frames[0].h)<.005);
    for(const [i,f] of frames.entries()){
      const aspect=f.w/f.h, t=f.t;
      if(!valid||gapMS(t,last)>1200)tracks=[];
      last=t;
      const objects=f.dets.map(object).filter(d=>(d.score>=s.score||d.override)&&!d.excluded)
         .map(o=>({...o,kind:o.override||o.kind}));
      const people=objects.filter(d=>d.kind==='person');
      const vehicles=objects.filter(d=>d.kind!=='person');
      const count={motor:0,bike:0,person:people.length};
      const paired=match(tracks,vehicles,t,aspect);
      for(const tr of tracks)tr.missed++;
      for(const v of vehicles){
        count[v.kind]++;
        let tr=paired.get(v);
        if(!tr){
          tr={id:++next,hits:0,dx:0,dy:0,sides:{},zones:{},history:[],fast:false};
          tracks.push(tr);
        }else{
          let dt=t-tr.at;
          tr.dx=.6*(v.x-tr.o.x)/dt+.4*tr.dx;
          tr.dy=.6*(v.y-tr.o.y)/dt+.4*tr.dy;
        }
        tr.at=t;tr.o=v;tr.missed=0;tr.hits++;
        tr.history.push({pt:[v.x,v.y],t,frame:i});tr.history=tr.history.slice(-12);
        v.track=tr.id;v.trail=tr.history.map(p=>p.pt);
        v.speed=valid&&v.kind==='bike'?speed(tr,aspect,s.cal):null;
        const emit=(type,text,why,detail={})=>{
          events.push({id:[i,v.idx,type].join('-'),i,idx:v.idx,t,kind:v.kind,score:v.score,
            type,summary:labels[v.kind]+text,why,track:tr.id,...detail});
        };
        for(const [zone,name] of [['red','禁行区'],['walk','步行区']]){
          if(!s[zone])continue;
          const inside=G.inside([v.x,v.y],s[zone]),prev=tr.zones[zone];
          if(inside&&!prev){
            if(valid&&prev===false)emit(zone,'驶入'+name,'同一短轨迹的框底中点由区外到区内。请核对前后图。');
            else emit(zone+'-inside','位于'+name,'首次可见时已经在区内，不能确认驶入。');
          }
          tr.zones[zone]=inside;
        }
        if(valid&&s.line){
          let sign=G.stepLine(tr,{id:'main',points:s.line},t,2,aspect);
          if(sign){flow[v.kind]++;flow[sign>0?'pos':'neg']++;v.cross=sign;}
        }
        if(v.speed){
          const rel=v.speed.unit!=='km/h';
          let nearby=nearPeople(v,people,aspect,s.cal);
          const triggered=nearby>=2&&v.speed.value>=(rel?s.relative:s.kmh);
          if(triggered&&!tr.fast)emit('fast','疑似快速穿行',
            '附近有 '+nearby+' 个行人候选，'+(rel?'图像位移较快，未测得实际车速。':'按地面标定估算，请复核标定和透视。'),
            {speed:v.speed,nearby});
          if(triggered)tr.fast=true;
        }
      }
      tracks=tracks.filter(tr=>tr.missed<2);
      series.push({objects,count,flow:{...flow}});
    }
    return {series,events,flow,valid};
  }
  function simulated(){
    // Deterministic geometry-only exercise; intentionally bypasses the detector.
    return Array.from({length:11},(_,i)=>{
      const box=(kind,x,y,w,h)=>({kind,box:[x-w/2,y-h,x+w/2,y],score:1,coco:-1});
      return {w:1280,h:720,t:i*.1,sim:true,ms:null,dets:[
        box('bike',.14+i*.068,.64,.09,.09),box('person',.45,.545,.035,.14),
        box('person',.49,.735,.04,.16),box('person',.59,.54,.045,.14),box('person',.63,.74,.045,.14)]};
    });
  }
  const api={labels,process,simulated,PRESET,DEFAULTS};
  if(typeof module!=='undefined')module.exports=api;
  scope.Road=api;
})(globalThis);
