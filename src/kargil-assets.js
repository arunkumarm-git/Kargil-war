/* Kargil game assets: all made in code. Needs global THREE. Units are metres, +Z is forward.
   Usage: const s = KargilAssets.soldier('arjun'); scene.add(s); */
(function () {
const T = THREE, A = {};
const mats = {};
const mat = c => mats[c] || (mats[c] = new T.MeshStandardMaterial({color:c, roughness:.9, flatShading:true}));
function tex(base, spots, n, size, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0,0,256,256);
  for (let i=0;i<n;i++) { g.fillStyle = spots[i%spots.length]; g.beginPath();
    g.ellipse(Math.random()*256, Math.random()*256, Math.random()*size+1, Math.random()*size/2+1, Math.random()*3, 0, 7); g.fill(); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat,repeat); t.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({map:t, roughness:1});
}
function add(p, geo, m, x=0, y=0, z=0) {
  const o = new T.Mesh(geo, typeof m === 'number' ? mat(m) : m);
  o.position.set(x,y,z); o.castShadow = o.receiveShadow = true; p.add(o); return o;
}
const box = (p,w,h,d,m,x,y,z) => add(p,new T.BoxGeometry(w,h,d),m,x,y,z);
const cyl = (p,r,h,m,x,y,z,r2=r,s=10) => add(p,new T.CylinderGeometry(r,r2,h,s),m,x,y,z);
const ball = (p,r,m,x,y,z) => add(p,new T.SphereGeometry(r,10,8),m,x,y,z);
const grp = (p,x=0,y=0,z=0) => { const g = new T.Group(); g.position.set(x,y,z); if(p)p.add(g); return g; };

A.rifle = () => { const g = grp();
  box(g,.07,.12,.45,0x222426,0,0,0); box(g,.06,.14,.28,0x5a3b22,0,-.03,-.34);
  cyl(g,.018,.5,0x151515,0,.02,.45).rotation.x = Math.PI/2;
  box(g,.05,.2,.08,0x151515,0,-.14,.08).rotation.x = .25; box(g,.02,.05,.02,0x151515,0,.07,.62);
  return g; };

/* who: arjun, thapa, rao, joseph, imran, enemy. userData.walk(seconds) animates, walk(0) stands. */
A.soldier = (who='arjun') => {
  const foe = who === 'enemy';
  const cloth = foe ? tex('#77705c',['#5d5848','#8d8670'],90,28,1) : tex('#6b7044',['#4a4f2c','#8a7a4c','#343820'],90,28,1);
  const g = grp(), skin = who==='thapa' ? 0xb27c55 : 0xa86f48, boot = 0x25201a;
  box(g,.48,.62,.28,cloth,0,1.21,0); box(g,.5,.08,.3,0x39351f,0,.92,0);
  ball(g,.15,skin,0,1.68,0);
  const hat = ball(g,.175,foe?0x8d8670:0x4a4f2c,0,1.73,0); hat.scale.y = .7;
  if (who==='rao') box(g,.3,.03,.14,0x343820,0,1.71,.17);
  if (who==='thapa') box(g,.14,.03,.03,0x2a221c,0,1.63,.14);
  const limb = (x,y,len,w,endColor) => { const j = grp(g,x,y,0);
    box(j,w,len,w,cloth,0,-len/2,0); box(j,w+.02,.14,w+.08,endColor,0,-len-.04,.03); return j; };
  const legL = limb(-.13,.9,.76,.18,boot), legR = limb(.13,.9,.76,.18,boot);
  const armL = limb(-.32,1.48,.54,.13,skin), armR = limb(.32,1.48,.54,.13,skin);
  box(g,.38,.44,.18,foe?0x5d5848:0x55552f,0,1.24,-.23);
  if (who==='joseph') { box(g,.14,.04,.02,0xc0262c,0,1.3,-.33); box(g,.04,.14,.02,0xc0262c,0,1.3,-.33); }
  if (who==='imran') { box(g,.24,.3,.12,0x222426,0,1.3,-.37); cyl(g,.008,.8,0x111111,.09,1.82,-.37); }
  const r = A.rifle(); r.position.set(.08,1.14,.3); r.rotation.y = -.45; g.add(r);
  armL.rotation.x = armR.rotation.x = -.7; armL.rotation.z = .35;
  g.userData.walk = t => { const s = Math.sin(t*7)*.6; legL.rotation.x = s; legR.rotation.x = -s; };
  return g; };

A.binoculars = () => { const g = grp();
  [-.06,.06].forEach(x => { cyl(g,.045,.17,0x22251c,x,0,0,.055).rotation.x = Math.PI/2; });
  box(g,.06,.03,.07,0x151515); return g; };
A.radio = () => { const g = grp(); box(g,.3,.4,.16,0x3d4228,0,.2,0); cyl(g,.008,.7,0x111111,.1,.7,0);
  [-.07,.03].forEach(x => cyl(g,.03,.03,0x999999,x,.3,.09).rotation.x = Math.PI/2); return g; };
A.medkit = () => { const g = grp(); box(g,.4,.28,.2,0x4a4f2c,0,.14,0);
  box(g,.16,.05,.01,0xc0262c,0,.14,.11); box(g,.05,.16,.01,0xc0262c,0,.14,.11); return g; };
A.notebook = () => { const g = grp(); box(g,.22,.04,.3,0x5a3b22,0,.02,0); box(g,.2,.025,.28,0xe8dfc4,.012,.022,0); return g; };
A.crate = () => { const g = grp(); box(g,.8,.45,.5,0x5b5a36,0,.225,0);
  [-.28,.28].forEach(x => box(g,.06,.47,.52,0x2f3020,x,.23,0)); return g; };

A.truck = () => { const g = grp(), green = 0x4c5434;
  box(g,2.2,.3,5,0x2b2d22,0,.85,0); box(g,2.3,1.3,1.5,green,0,1.65,1.6);
  box(g,2,.55,.05,0x8fb3c4,0,1.95,2.37);
  box(g,2.3,.5,3,green,0,1.25,-.9); box(g,2.3,1.2,3,0x77704a,0,2.1,-.9);
  const wheels = [];
  [-1.15,1.15].forEach(x => [1.7,-.4,-1.8].forEach(z => { const w = grp(g,x,.55,z);
    cyl(w,.55,.4,0x161616,0,0,0,.55,14).rotation.z = Math.PI/2; box(w,.42,.5,.12,0x55584a); wheels.push(w); }));
  g.userData.roll = d => wheels.forEach(w => w.rotation.x += d/.55);
  return g; };

A.artillery = () => { const g = grp(), c = 0x4c5434;
  [-.8,.8].forEach(x => { cyl(g,.5,.25,0x161616,x,.5,0).rotation.z = Math.PI/2;
    box(g,.15,.15,2,c,x*.6,.25,-1.1).rotation.y = x*.3; });
  box(g,1.4,.7,.1,c,0,1,.3);
  const barrel = cyl(g,.1,2.8,0x2b2d22,0,1.3,1,.15); barrel.rotation.x = 1.25; return g; };

A.rock = (size=1, color=0x77706a) => {
  const geo = new T.IcosahedronGeometry(size,1), p = geo.attributes.position, v = new T.Vector3();
  for (let i=0;i<p.count;i++) { v.fromBufferAttribute(p,i);
    const k = 1 + .25*Math.sin(v.x*7/size+v.y*3/size)*Math.cos(v.z*5/size+v.y*4/size);
    p.setXYZ(i, v.x*k, v.y*k*.7, v.z*k); }
  geo.computeVertexNormals(); const g = grp(); add(g,geo,color,0,size*.45,0); return g; };

A.sandbagWall = (bags=6, rows=3) => { const g = grp();
  const geo = new T.SphereGeometry(.3,8,6);
  for (let r=0;r<rows;r++) for (let i=0;i<bags-(r%2);i++)
    add(g,geo,(i+r)%2?0x9a8a64:0x8b7c58,(i-(bags-1)/2)*.55+(r%2)*.275,.14+r*.24,0).scale.set(1,.45,.65);
  return g; };
A.bunker = () => { const g = grp();
  const f = A.sandbagWall(7,4); f.position.z = 1.2; g.add(f);
  [-1.9,1.9].forEach(x => { const s = A.sandbagWall(5,5); s.rotation.y = Math.PI/2; s.position.x = x; g.add(s); });
  box(g,4.4,.25,3,0x57524a,0,1.4,0);
  [-1.4,0,1.3].forEach(x => { const r = A.rock(.45); r.position.set(x,1.4,0); g.add(r); });
  return g; };
A.tent = () => { const g = grp(); const t = cyl(g,0,1.5,0x6b7044,0,.75,0,1.8,4); t.rotation.y = Math.PI/4;
  box(g,.6,.8,.05,0x2f3020,0,.4,.98); return g; };
A.rope = (len=8) => { const g = grp(); cyl(g,.025,len,0xc2a870,0,len/2,0);
  for (let y=.5;y<len;y+=.6) ball(g,.045,0xa88f5c,0,y,0); return g; };
A.checkpoint = () => { const g = grp(); cyl(g,.04,1.6,0x333333,0,.8,0); box(g,.5,.3,.03,0xffb000,.27,1.45,0); return g; };

/* Indian flag, 3:2. userData.wave(seconds) animates it. */
A.flag = () => { const c = document.createElement('canvas'); c.width=300; c.height=200; const x = c.getContext('2d');
  ['#ff9933','#ffffff','#138808'].forEach((col,i)=>{ x.fillStyle=col; x.fillRect(0,i*200/3,300,67); });
  x.strokeStyle='#000080'; x.lineWidth=3; x.beginPath(); x.arc(150,100,29,0,7); x.stroke();
  x.lineWidth=1.5; for(let i=0;i<24;i++){ const a=i*Math.PI/12; x.beginPath(); x.moveTo(150,100); x.lineTo(150+29*Math.cos(a),100+29*Math.sin(a)); x.stroke(); }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
  const g = grp(); cyl(g,.04,3.2,0xbbbbbb,0,1.6,0);
  const geo = new T.PlaneGeometry(1.5,1,20,8);
  add(g,geo,new T.MeshStandardMaterial({map:t,side:T.DoubleSide}),.79,2.7,0);
  const p = geo.attributes.position;
  g.userData.wave = s => { for(let i=0;i<p.count;i++){ const u=p.getX(i)+.75; p.setZ(i,Math.sin(u*5-s*6)*.08*u); } p.needsUpdate=true; geo.computeVertexNormals(); };
  return g; };

/* Mountain ground. Use userData.heightAt(x,z) to place things and keep the player on it. */
A.terrain = (size=120, height=18, snow=false) => {
  const h = (x,z) => { const r = Math.max(0, -z/size + .5);
    return r*r*height + (Math.sin(x*.13)*Math.cos(z*.11)*1.6 + Math.sin(x*.37+z*.29)*.5)*r; };
  const geo = new T.PlaneGeometry(size,size,90,90); geo.rotateX(-Math.PI/2);
  const p = geo.attributes.position;
  for (let i=0;i<p.count;i++) p.setY(i, h(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const m = snow ? tex('#e8eef2',['#d3dde6','#ffffff','#8c8a88'],600,5,12) : tex('#8a7a66',['#736454','#9d8e78','#5f574d'],1500,5,12);
  const g = grp(); add(g,geo,m); g.userData.heightAt = h; return g; };

/* Effects: each returns a group; call userData.update(dt) every frame. */
A.snowfall = (n=1500, area=40) => { const a = new Float32Array(n*3).map((_,i)=> i%3===1 ? Math.random()*15 : (Math.random()-.5)*area);
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(a,3));
  const g = grp(); g.add(new T.Points(geo,new T.PointsMaterial({color:0xffffff,size:.08})));
  g.userData.update = dt => { for(let i=0;i<n;i++){ a[i*3]+=dt*1.5; a[i*3+1]-=dt*2; if(a[i*3+1]<0)a[i*3+1]=15; if(a[i*3]>area/2)a[i*3]-=area; } geo.attributes.position.needsUpdate=true; };
  return g; };
A.explosion = () => { const g = grp(), bits = [];
  for (let i=0;i<30;i++) { const m = new T.Mesh(new T.IcosahedronGeometry(.15+Math.random()*.2), new T.MeshBasicMaterial({color:[0xffb000,0xd9531e,0x555048][i%3],transparent:true}));
    g.add(m); bits.push({m,v:new T.Vector3(Math.random()-.5,Math.random(),Math.random()-.5).multiplyScalar(9)}); }
  let age = 0;
  g.userData.update = dt => { age+=dt; bits.forEach(b=>{ b.v.y-=9*dt; b.m.position.addScaledVector(b.v,dt); b.m.material.opacity=Math.max(0,1-age/1.2); }); g.userData.done = age>1.2; };
  return g; };

/* Sounds. Call after a click or key press, because browsers block audio before that. */
let ac;
function noise(dur, freq, vol) { ac = ac || new AudioContext(); ac.resume();
  const b = ac.createBuffer(1, ac.sampleRate*dur, ac.sampleRate), d = b.getChannelData(0);
  for (let i=0;i<d.length;i++) d[i] = (Math.random()*2-1)*Math.pow(1-i/d.length,3);
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer=b; f.type='lowpass'; f.frequency.value=freq; g.gain.value=vol; s.connect(f).connect(g).connect(ac.destination); s.start(); }
function tone(f1, f2, dur, vol) { ac = ac || new AudioContext(); ac.resume();
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
  o.frequency.setValueAtTime(f1,t); o.frequency.exponentialRampToValueAtTime(f2,t+dur);
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(.001,t+dur);
  o.connect(g).connect(ac.destination); o.start(); o.stop(t+dur); }
A.sound = {
  shot: () => noise(.25,3500,.6),
  explosion: () => { noise(1.6,500,1); tone(90,30,.8,.5); },
  whistle: () => tone(2200,500,1.4,.2),
  radio: () => { noise(.3,2500,.2); tone(900,900,.15,.1); },
  step: () => noise(.08,900,.25)
};
window.KargilAssets = A;
})();
