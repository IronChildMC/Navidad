import { API_URL } from './api.js';

const getPlayer = () => { try { return JSON.parse(localStorage.getItem('navidad-player') || 'null'); } catch { return null; } };
let player = getPlayer();

const POSE_NAMES = { t_pose:'Pose en T', left_up:'Brazo izquierdo arriba', right_up:'Brazo derecho arriba', both_up:'Los dos brazos arriba', crossed:'Brazos cruzados' };
let modal, video, canvas, ctx, detector, stream, currentPose = null, loop = false, submitted = false, goodSince = 0, closedByUser = false, activeRound = null, renderedPose = null, avatarRenderer = null, avatarScene = null, avatarCamera = null, avatarGroup = null, threeLib = null, avatarAnimationId = 0;

function figure() { return '<canvas id="pose3d-avatar"></canvas>'; }
async function init3DAvatar(pose) {
  if (renderedPose === pose && avatarRenderer) return;
  renderedPose = pose;
  const host = modal.querySelector('#pose3d-figure'); host.innerHTML = figure();
  const T = threeLib || (threeLib = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js'));
  if (avatarRenderer) { avatarRenderer.dispose(); avatarRenderer = null; }
  const animationId = ++avatarAnimationId;
  avatarScene = new T.Scene(); avatarScene.background = new T.Color(0x193329);
  avatarCamera = new T.PerspectiveCamera(35, 1, .1, 100); avatarCamera.position.set(0, 1.25, 5.4); avatarCamera.lookAt(0, 1.05, 0);
  avatarRenderer = new T.WebGLRenderer({canvas:host.querySelector('canvas'),antialias:true,alpha:false});
  avatarRenderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  avatarRenderer.outputColorSpace = T.SRGBColorSpace;
  avatarScene.add(new T.HemisphereLight(0xffffff,0x263c32,2.1));
  const light=new T.DirectionalLight(0xffe6b5,2.3);light.position.set(-3,5,5);avatarScene.add(light);
  avatarGroup = new T.Group(); avatarScene.add(avatarGroup);
  const mat=new T.MeshStandardMaterial({color:0xf0c66c,roughness:.48,metalness:.08});
  const jointMat=new T.MeshStandardMaterial({color:0xffe6aa,roughness:.4});
  const limb=(a,b,r=.075)=>{const A=new T.Vector3(...a),B=new T.Vector3(...b),d=new T.Vector3().subVectors(B,A);const mesh=new T.Mesh(new T.CylinderGeometry(r,r,d.length(),16),mat);mesh.position.copy(A).add(B).multiplyScalar(.5);mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());avatarGroup.add(mesh);};
  const ball=(p,r)=>{const m=new T.Mesh(new T.SphereGeometry(r,20,16),jointMat);m.position.set(...p);avatarGroup.add(m);};
  const head=[0,2.0,0],neck=[0,1.68,0],ls=[-.34,1.55,0],rs=[.34,1.55,0],hipL=[-.2,.78,0],hipR=[.2,.78,0],hip=[0,.82,0];
  limb(neck,hip,.14);limb(head,neck,.09);ball(head,.22);ball(ls,.1);ball(rs,.1);ball(hip,.11);limb(hip,hipL,.09);limb(hip,hipR,.09);
  let le, re;
  if(pose==='t_pose'){le=[-.78,1.55,0];re=[.78,1.55,0];}
  else if(pose==='left_up'){le=[-.62,2.18,0];re=[.82,1.55,0];}
  else if(pose==='right_up'){le=[-.82,1.55,0];re=[.62,2.18,0];}
  else if(pose==='both_up'){le=[-.58,2.22,0];re=[.58,2.22,0];}
  else {le=[.30,1.13,.28];re=[-.30,1.13,.28];}
  const elbowL=pose==='crossed'?[-.02,1.34,.23]:[-.56,(ls[1]+le[1])/2,0];
  const elbowR=pose==='crossed'?[.02,1.34,.23]:[.56,(rs[1]+re[1])/2,0];
  limb(ls,elbowL,.075);limb(elbowL,le,.065);limb(rs,elbowR,.075);limb(elbowR,re,.065);ball(elbowL,.085);ball(elbowR,.085);ball(le,.075);ball(re,.075);
  limb(hipL,[-.25,.12,0],.085);limb(hipR,[.25,.12,0],.085);ball([-.25,.12,0],.08);ball([.25,.12,0],.08);
  const resize=()=>{const w=Math.max(120,host.clientWidth),h=Math.max(160,host.clientHeight);avatarRenderer.setSize(w,h,false);avatarCamera.aspect=w/h;avatarCamera.updateProjectionMatrix();};
  resize(); if(window.ResizeObserver){new ResizeObserver(resize).observe(host);}
  const animate=(t)=>{if(!avatarRenderer || animationId!==avatarAnimationId)return;avatarGroup.rotation.y=-.12+Math.sin(t*.00055)*.10;avatarRenderer.render(avatarScene,avatarCamera);requestAnimationFrame(animate);};requestAnimationFrame(animate);
}
function ensureModal() {
  if (modal) return;
  modal = document.createElement('div'); modal.id = 'pose3d-modal'; modal.innerHTML = `
    <div class="pose3d-panel"><button class="pose3d-close" aria-label="Cerrar" title="Cerrar">×</button>
      <div class="pose3d-head"><span>🧍</span><div><h2>Pose en 3D</h2><p>¡Imita la figura antes que los demás!</p></div></div>
      <div class="pose3d-grid"><section class="pose3d-target"><h3>POSE OBJETIVO</h3><div id="pose3d-figure"></div><b id="pose3d-name">Preparando…</b></section>
      <section class="pose3d-camera"><h3>TU CÁMARA</h3><div class="pose3d-video"><video id="pose3d-video" playsinline muted></video><canvas id="pose3d-canvas"></canvas><div class="pose3d-camera-hint" id="pose3d-hint">Pulsa «Activar cámara» para empezar</div></div>
      <button class="gold" id="pose3d-start">📷 Activar cámara</button><div class="pose3d-meter"><i id="pose3d-meter-fill"></i></div><p id="pose3d-feedback">La cámara solo se procesa en tu dispositivo.</p></section></div>
      <div class="pose3d-result" id="pose3d-result" hidden></div>
    </div>`;
  document.body.append(modal);
  video=modal.querySelector('video'); canvas=modal.querySelector('canvas'); ctx=canvas.getContext('2d');
  modal.querySelector('.pose3d-close').onclick=()=>{closedByUser=true;modal.classList.remove('show');};
  modal.querySelector('#pose3d-start').onclick=startCamera;
}
async function api(path, body) {
  const res=await fetch(API_URL+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>({})); if(!res.ok) throw Object.assign(new Error(data.error||'Error'),{data,status:res.status}); return data;
}
async function refresh() {
  player = getPlayer(); if (!player?.slug) return;
  try {
    const s=await api('/api/pose/state');
    if (!s.active) return;
    ensureModal(); currentPose=s.poseId;
    if(activeRound!==s.roundId){activeRound=s.roundId;closedByUser=false;submitted=false;goodSince=0;}
    modal.querySelector('#pose3d-name').textContent=s.poseLabel || POSE_NAMES[s.poseId];
    if(renderedPose!==s.poseId) init3DAvatar(s.poseId).catch(e=>{console.error(e);modal.querySelector('#pose3d-figure').textContent='No se pudo cargar el modelo 3D.';});
    if(!closedByUser) modal.classList.add('show');
    if(s.winner){showWinner(s.winnerName, s.winner===player.slug);}
  } catch(e) { console.debug('Pose state',e); }
}
function showWinner(name,mine){
  if(!modal)return; const box=modal.querySelector('#pose3d-result'); box.hidden=false;
  box.textContent=mine?`🏆 ¡Has ganado! ${name} consigue +1 punto.`:`🏆 ${name} ha ganado esta ronda.`;
  modal.querySelector('#pose3d-feedback').textContent='La ronda ha terminado.';
}
async function startCamera(){
  const btn=modal.querySelector('#pose3d-start'); btn.disabled=true; btn.textContent='Iniciando cámara…';
  try {
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false});
    video.srcObject=stream; await video.play();
    const vision=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14');
    const fileset=await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
    detector=await vision.PoseLandmarker.createFromOptions(fileset,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',delegate:'GPU'},runningMode:'VIDEO',numPoses:1});
    canvas.width=video.videoWidth; canvas.height=video.videoHeight;
    modal.querySelector('#pose3d-hint').hidden=true; btn.textContent='Cámara activada';
    modal.querySelector('#pose3d-feedback').textContent='Colócate de cuerpo entero frente a la cámara.';
    if(!loop){loop=true; requestAnimationFrame(detectLoop);}
  } catch(e){console.error(e);btn.disabled=false;btn.textContent='📷 Reintentar cámara';modal.querySelector('#pose3d-feedback').textContent='No se pudo iniciar. Permite el acceso a la cámara y usa HTTPS.';}
}
function calcScore(lm, pose){
  const ids=[11,12,13,14,15,16,23,24]; if(ids.some(i=>!lm[i]||lm[i].visibility<.45))return 0;
  const L=lm[11],R=lm[12],LW=lm[15],RW=lm[16],LE=lm[13],RE=lm[14], mid=(L.y+R.y)/2, cx=(L.x+R.x)/2, span=Math.max(.12,Math.abs(R.x-L.x));
  const near=(a,b,t)=>Math.max(0,1-Math.abs(a-b)/t);
  if(pose==='t_pose')return (near(LW.y,mid,.16)+near(RW.y,mid,.16)+Math.min(1,Math.abs(LW.x-L.x)/(span*.9))+Math.min(1,Math.abs(RW.x-R.x)/(span*.9)))/4;
  if(pose==='left_up')return (Math.max(0,Math.min(1,(mid-LW.y)/.35))+near(RW.y,mid,.2)+Math.min(1,Math.abs(LW.x-L.x)/(span*.6)))/3;
  if(pose==='right_up')return (Math.max(0,Math.min(1,(mid-RW.y)/.35))+near(LW.y,mid,.2)+Math.min(1,Math.abs(RW.x-R.x)/(span*.6)))/3;
  if(pose==='both_up')return (Math.max(0,Math.min(1,(mid-LW.y)/.35))+Math.max(0,Math.min(1,(mid-RW.y)/.35)))/2;
  if(pose==='crossed')return (near(LW.x,R.x,.22)+near(RW.x,L.x,.22)+near(LW.y,RW.y,.22))/3;
  return 0;
}
function detectLoop(){
  if(!loop||!detector||video.readyState<2){requestAnimationFrame(detectLoop);return;}
  const now=performance.now(); const out=detector.detectForVideo(video,now); ctx.clearRect(0,0,canvas.width,canvas.height);
  const lm=out.landmarks?.[0]; let score=0;
  if(lm){
    const links=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];
    ctx.strokeStyle='#7cf0ad';ctx.lineWidth=4;ctx.fillStyle='#fff';
    for(const [a,b] of links){ctx.beginPath();ctx.moveTo(lm[a].x*canvas.width,lm[a].y*canvas.height);ctx.lineTo(lm[b].x*canvas.width,lm[b].y*canvas.height);ctx.stroke();}
    for(const i of [11,12,13,14,15,16,23,24,25,26,27,28]){ctx.beginPath();ctx.arc(lm[i].x*canvas.width,lm[i].y*canvas.height,5,0,Math.PI*2);ctx.fill();}
    score=calcScore(lm,currentPose);
  }
  modal.querySelector('#pose3d-meter-fill').style.width=Math.round(score*100)+'%';
  modal.querySelector('#pose3d-feedback').textContent=score>=.82?'¡Perfecto! Mantén la pose…':lm?'Ajusta brazos y hombros para copiar la figura.':'No detecto tu cuerpo entero. Aléjate un poco.';
  if(score>=.82){if(!goodSince)goodSince=now;if(now-goodSince>650&&!submitted){submitted=true;claim(score);}}else goodSince=0;
  requestAnimationFrame(detectLoop);
}
async function claim(score){
  player=getPlayer(); if(!player?.slug)return;
  try{const r=await api('/api/pose/claim',{player:player.slug,poseId:currentPose,score});if(r.ok)showWinner(r.winnerName,true);else showWinner(r.winnerName||'Otro jugador',false);}
  catch(e){if(e.data?.error==='taken')showWinner(e.data.winnerName||'Otro jugador',false);else {submitted=false;modal.querySelector('#pose3d-feedback').textContent='No se pudo registrar. Sigue intentándolo.';}}
}
window.addEventListener('beforeunload',()=>{loop=false;stream?.getTracks().forEach(t=>t.stop());});
refresh(); setInterval(refresh,2500);
