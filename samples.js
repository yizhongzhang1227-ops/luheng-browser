'use strict';
const createExample=(()=>{
// Original deterministic vector street. No stored frames, predictions or model calls in the renderer.
// Camera is affine with the lower 360 pixels covering 20 x 12 metres. Feet/wheels touch ground.
const createCanvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const W=960,H=540;const canvas=createCanvas(W,H);let c=canvas.getContext('2d');
const pal=['#d86444','#bce2ec','#ffbd59','#ac3334','#eeeeeb','#327978','#638695','#9b9569'];
const coats=['#ff8d6d','#664f78','#314157','#e4b03a','#45675f','#bb3333','#436b9d','#e3ddd4'];
const mod=(x,m)=>((x%m)+m)%m;
function rnd(seed){let n=(seed|0)>>>0;return ()=>{n=(Math.imul(1664525,n)+1013904223)>>>0;return n/4294967296}}
function rect(x,y,w,h,col){c.fillStyle=col;c.fillRect(x,y,w,h)}
function circle(x,y,r,color,ry=r){c.beginPath();c.ellipse(x,y,r,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill()}
function line(p,col,w=2){c.beginPath();c.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);c.lineWidth=w;c.lineCap='round';c.lineJoin='round';c.strokeStyle=col;c.stroke()}
function shape(d,col,stroke,w=1){let p=new Path2D(d);c.fillStyle=col;c.fill(p);if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke(p)}}
function grad(y,h,...colors){let g=c.createLinearGradient(0,y,0,y+h);colors.forEach((k,i)=>g.addColorStop(i/(colors.length-1),k));return g}
function wheel(x,y,r,spin,cycle=false){
 c.save();c.translate(x,y);c.rotate(spin);
 circle(0,0,r,cycle?'#253139':'#1c222b');
 if(cycle){
  c.globalCompositeOperation='source-over';circle(0,0,r-2,'#adb8b6');circle(0,0,r-3,'#7b8587');
  for(let i=0;i<12;i++){c.rotate(Math.PI/6);line([0,0,r-3,0],'#c9cfcd',.6)}
 }else{
  circle(0,0,r*.72,'#bcc2c5');circle(0,0,r*.62,'#3e4449');
  for(let i=0;i<6;i++){c.rotate(Math.PI/3);line([0,0,r*.61,0],'#b4babd',r*.17)}
 }
 circle(0,0,r*.19,'#616975');c.restore();
}
function vehicle(x,y,scale,col,dir,idx){
 c.save();c.translate(x,y);c.scale(scale*dir,scale);
 circle(2,-2,119,'#0c15255a',7);circle(6,-4,106,'#101b2a80',5);
 shape('M-112 -37 L-108 -56 Q-106 -60 -80 -61 Q-56 -89 -30 -91 L17 -91 Q34 -91 76 -60 L98 -55 Q114 -50 115 -34 L114 -16 L92 -14 Q91 -42 70 -42 Q47 -42 48 -13 L-49 -13 Q-48 -41 -71 -41 Q-93 -41 -94 -13 L-113 -16Z',grad(-91,80,'#fff',col,col,col,'#374453'),'#28373d',1.5);
 shape('M-71 -60 Q-52 -85 -30 -86 H-18 L-18 -61Z',grad(-86,26,'#9eb4bd','#253d4b'),'#132a38',2.5);
 shape('M-12 -86 L16 -86 Q31 -86 63 -60 L-12 -61Z',grad(-86,27,'#738f9d','#182832'),'#18252f',2.5);
 shape('M-77 -59 L-84 -62 Q-71 -73 -62 -77 Z','#384953');
 line([-14,-59,-14,-20],'#384553',1);line([57,-57,47,-21],'#485365',1);
 line([-67,-57,-56,-21],'#434f54',.8);line([-43,-18,44,-18],'#2c3b46',3);
 line([-99,-54,98,-54],'#ffffff8a',1.4);
 rect(-30,-49,10,3,'#343f44');rect(-4,-49,10,3,'#343f44');rect(-111,-52,11,10,'#ae1c1b');
 shape('M88 -48 L111 -46 L116 -36 L100 -37Z','#f4edd8','#c9bfac');rect(101,-25,11,5,'#353b41');
 circle(48,-59,8,'#18252d',4);circle(48,-60,7,col,3);
 for(let dx of [-71,70])wheel(dx,-19,19,x/19);
 c.restore()
}
function pedestrian(x,y,s,col,phase,dir=1){
 c.save();c.translate(x,y);c.scale(s*dir,s);
 circle(1,-.5,16,'#14253350',2.8);
 const skin='#be8261',swing=7*Math.sin(phase);
 for(let sign of [-1,1]){
   const k=sign*swing;
   line([sign*3,-45,sign*4+k*.5,-23,k,-4],sign==1?'#253844':'#15232f',8);
   line([k-1,-3,k+6,-3],sign==1?'#e7e8dd':'#081d2a',5)
 }
 line([2,-68,9+swing,-52,7+swing,-43],skin,5);
 line([0,-67,10+swing*.6,-57],col,8);
 rect(-4,-78,9,9,skin);circle(1,-83,7,skin,9);circle(6,-83,3,skin,2);
 shape('M-6 -78 Q-13 -96 3 -94 Q10 -94 10 -87 L1 -88 L-4 -81Z','#2e2825');
 shape('M-8 -72 Q3 -77 9 -69 L11 -46 L8 -42 H-10Z',col,'#222f379c',.6);
 line([-6,-66,-10-swing*.5,-53,-5-swing,-41],skin,5.4);line([-6,-67,-10-swing*.4,-57],col,7);
 line([-8,-68,-8,-46],'#00000024',3);
 c.restore()
}
function bicycle(x,y,s,col,dir,phase){
 c.save();c.translate(x,y);c.scale(s*dir,s);circle(0,0,64,'#17202c44',3);
 wheel(-37,-24,24,phase,true);wheel(37,-24,24,phase,true);
 line([-37,-24,-15,-51,0,-22,24,-53,-15,-51],'#c23a2b',3);
 line([-37,-24,0,-22,-19,-58],'#d65524',3);
 line([37,-24,23,-57,20,-65,33,-66],'#253539',3);line([-27,-58,-12,-58],'#121c26',4);
 const dx=Math.cos(phase)*7,dy=Math.sin(phase)*7;
 circle(0,-22,7,'#333',5);line([-19,-60,5,-46,-dx,-24-dy],'#162131',9);
 line([-16,-61,11,-50,dx,-24+dy],'#34445a',9);line([dx-1,-23+dy,dx+10,-23+dy],'#eee7d8',5);
 line([-15,-67,4,-93,18,-94],col,20);
 shape('M-24 -63 L-5 -96 Q9 -106 19 -98 L18 -83 L-8 -59Z',col);
 line([12,-90,19,-75,32,-66],'#ce976a',6);line([11,-92,17,-83],col,9);
 circle(19,-106,8.5,'#c99976',10);
 shape('M7 -106 Q9 -121 24 -118 L33 -110Z','#e6e7d6','#3d555d',1);
 line([21,-109,28,-108],'#1f3344',2);
 c.restore()
}
function city(seed,kind){
 const bg=createCanvas(W,H),r=rnd(seed*914+314);c=bg.getContext('2d');
 rect(0,0,W,H,'#bcc7c4');
 for(let x=-20;x<W;x+=170){
  rect(x,0,170,203,pal[Math.floor(r()*3)]);
  rect(x+6,0,155,52,'#d6ccbd');
  for(let j=0;j<4;j++){
   rect(x+11+40*j,-8,28,54,'#f0e8d5');rect(x+13+40*j,-4,24,44,'#4e686d');
   rect(x+24+40*j,0,2,40,'#b6bcb6')
  }
  rect(x,51,170,11,'#8e8073');rect(x+7,73,158,124,'#808581');
  rect(x+12,80,148,116,grad(80,118,'#152e34','#51767a','#2d424a'));
  for(let k=0;k<8;k++)rect(x+14+17*k,130+r()*18,6+9*r(),40,'#ccdfda29');
  for(let k=0;k<5;k++)rect(x+10+37*k,88,4,112,'#1e4859');
  rect(x+9,62,155,29,coats[Math.floor(r()*5)]);rect(x+11,92,151,7,'#26353c56');
  rect(x+9,196,155,5,'#606260');rect(x+1,55,7,148,'#e6dcc7');
 }
 rect(0,202,W,70,'#ccc7b9');rect(0,257,W,H-257,grad(257,283,'#858988','#6e7376','#767a80'));
 for(let n=0;n<8000;n++){let v=r();rect(r()*960,205+r()*335,1+r()*3,.7,v>.45?'#ffffff12':'#00000016')}
 for(let x=0;x<W;x+=65){rect(x,250,64,6,'#ddd8c8');rect(x,256,64,4,'#606563')}
 for(let x=0;x<W;x+=120)rect(x,349,62,3,'#dcdace');
 for(let y=270;y<518;y+=27)rect(520,y,169,11,'#deded1b5');
 rect(0,508,W,5,'#e6e2cd');rect(0,525,W,16,'#b2aa99');
 for(let xx of [100,470,906]){
  rect(xx-3,10,9,218,'#6e5741');
  for(let n=0;n<115;n++){
   let a=r()*6.28,rr=Math.sqrt(r())*79;
   circle(xx+rr*Math.cos(a),37+rr*Math.sin(a),10+r()*8,['#345240','#4a7151','#607c47','#7b934b','#537046'][Math.floor(r()*5)])
  }
 }
 for(let xx of [56,305,720,870]){rect(xx,179,6,64,'#3f4b4d');rect(xx,184,6,6,'#e7ecce')}
 c=canvas.getContext('2d');return bg
}
const setups=new Map();
function render(seed,i,mode='hour'){
 const t=i*(mode==='hour'?1.2:.1);
 if(!setups.has(seed))setups.set(seed,city(seed,mode));c.drawImage(setups.get(seed),0,0);
 for(let j=0;j<3;j++){
   const x=mod(327*j+t*(25+j*4)+seed*91,1040)-40;
   pedestrian(x,220+7*j,.95,coats[(seed+j)%8],t*4+2*j);
 }
 if(mode==='hour'){
  // Two asynchronous streams. The near lane crosses an imaginary red zone, the far lane is a negative control.
  const lane=(right,period,y,origin)=>{
   const cy=Math.floor((t+origin)/period),u=mod(t+origin,period)/period;
   const dir=right?1:-1, x=right?-174+u*1308:1134-u*1308,scale=right?1.17:.85;
   const contact=y+4*Math.sin(cy*3.4+seed);
   if(x>=-145&&x<=1105){
    vehicle(x,contact,scale,pal[mod(cy+origin+seed,8)],dir,cy);
   }
  };
  lane(false,20.33+seed*.19,312,3+seed);lane(true,17.21+seed*.25,443,6+seed)
 }else{
  const v=mode==='slow'?2.5:6.5+seed*.25;
  const dx=t*v*48;
  const x=seed%2===1?100+dx:860-dx;
  const y=410;
  if(mode!=='alone')for(let k=0;k<3;k++)pedestrian(393+82*k+6*Math.sin(t+seed+k),330+6*k,1.3,coats[(seed+k+2)%8],t*2+k);
  bicycle(x,y,1.43,coats[(seed+2)%8],seed%2===1?1:-1,dx/34);
 }
}
return async(key,i)=>{
 render(key==='a'?6:5,i,key==='a'?'hour':'fast');
 return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('合成图像生成失败')),'image/jpeg',.9))
};
})();
