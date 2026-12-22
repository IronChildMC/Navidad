// ============================================================
//  POSE EN 3D · ventana del minijuego
//  Izquierda: la figura objetivo en 3D (se puede girar con el dedo).
//  Derecha: tu cuerpo en 3D en directo (MediaPipe), con cada brazo/pierna
//  en verde si coincide con la figura y en rojo si no.
//  El primero que mantiene la pose gana el punto (lo decide el servidor).
// ============================================================
import { API_URL } from './api.js';
import { POSES, SEGS, targetJoints, playerJoints, smoothJoints, evaluate, feedback, OK, HOLD_MS } from './pose-engine.js';
import { createRig } from './pose-rig.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const MP_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const getPlayer = () => { try { return JSON.parse(localStorage.getItem('navidad-player') || 'null'); } catch { return null; } };
let player = getPlayer();

const REST = targetJoints('__reposo__');   // muñeco de pie con los brazos caídos

let modal, video, detector, stream;
let currentPose = null, renderedPose = null;
let detecting = false, submitted = false, goodSince = 0, closedByUser = false, activeRound = null;
let smooth = null, lastSeen = 0, lastVideoTime = -1;

// 3D
let T = null, views = null, yawUser = 0, dragging = false, dragX = 0;

const $ = (sel) => modal.querySelector(sel);

// ---------------------------------------------------------------- 3D
function makeView(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  const scene = new T.Scene();
  scene.background = new T.Color(0x193329);
  const camera = new T.PerspectiveCamera(35, 0.75, 0.1, 100);
  camera.position.set(0, 1.25, 5.4);
  camera.lookAt(0, 1.05, 0);
  scene.add(new T.HemisphereLight(0xffffff, 0x263c32, 2.1));
  const key = new T.DirectionalLight(0xffe6b5, 2.3); key.position.set(-3, 5, 5); scene.add(key);
  const rim = new T.DirectionalLight(0x7dd3fc, 1.1); rim.position.set(3, 3, -4); scene.add(rim);
  const rig = createRig(T);
  scene.add(rig.group);
  const view = { renderer, scene, camera, rig, canvas };
  const resize = () => {
    const box = canvas.parentElement;
    const w = Math.max(120, box.clientWidth), h = Math.max(160, box.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas.parentElement);
  return view;
}

async function ensureViews() {
  if (views) return views;
  T ||= await import(THREE_URL);
  views = { target: makeView($('#pose3d-target-canvas')), me: makeView($('#pose3d-me-canvas')) };
  views.me.rig.update(REST);

  // girar la figura objetivo con el dedo o el ratón
  const c = views.target.canvas;
  c.addEventListener('pointerdown', (e) => { dragging = true; dragX = e.clientX; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', (e) => { if (dragging) { yawUser += (e.clientX - dragX) * 0.012; dragX = e.clientX; } });
  const up = () => { dragging = false; };
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);

  const loop = (t) => {
    requestAnimationFrame(loop);
    if (!modal.classList.contains('show')) return;
    if (!dragging) yawUser *= 0.93;
    views.target.rig.group.rotation.y = yawUser - 0.12 + Math.sin(t * 0.00055) * 0.1;
    views.target.renderer.render(views.target.scene, views.target.camera);
    views.me.renderer.render(views.me.scene, views.me.camera);
  };
  requestAnimationFrame(loop);
  return views;
}

function setTargetPose(id) {
  if (!views || renderedPose === id) return;
  renderedPose = id;
  views.target.rig.update(targetJoints(id));
}

// ---------------------------------------------------------------- ventana
function ensureModal() {
  if (modal) return;
  modal = document.createElement('div');
  modal.id = 'pose3d-modal';
  modal.innerHTML = `
    <div class="pose3d-panel">
      <button class="pose3d-close" aria-label="Cerrar" title="Cerrar">×</button>

      <div class="pose3d-head">
        <span>🧍</span>
        <div>
          <h2>Pose en 3D</h2>
          <p>¡Imita la figura antes que los demás!</p>
        </div>
      </div>

      <div class="pose3d-grid">
        <section class="pose3d-card">
          <h3>POSE OBJETIVO</h3>
          <div class="pose3d-view"><canvas id="pose3d-target-canvas"></canvas></div>
          <b id="pose3d-name">Preparando…</b>
          <small id="pose3d-pose-hint">Arrastra la figura para girarla.</small>
        </section>

        <section class="pose3d-card">
          <h3>TU POSE EN 3D</h3>
          <div class="pose3d-view">
            <canvas id="pose3d-me-canvas"></canvas>
            <video id="pose3d-video" class="pose3d-pip" playsinline muted></video>
            <div class="pose3d-camera-hint" id="pose3d-hint">Pulsa «Activar cámara» para empezar</div>
          </div>
          <div class="pose3d-meter"><i id="pose3d-meter-fill"></i></div>
          <small id="pose3d-feedback">La cámara solo se procesa en tu dispositivo.</small>
        </section>
      </div>

      <button class="gold pose3d-start" id="pose3d-start">📷 Activar cámara</button>
      <div class="pose3d-result" id="pose3d-result" hidden></div>
    </div>`;
  document.body.append(modal);
  video = $('#pose3d-video');
  $('.pose3d-close').onclick = () => { closedByUser = true; modal.classList.remove('show'); stopCamera(); };
  $('#pose3d-start').onclick = startCamera;
}

async function api(path, body) {
  const res = await fetch(API_URL + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Error'), { data, status: res.status });
  return data;
}

async function refresh() {
  player = getPlayer();
  if (!player?.slug) return;
  try {
    const s = await api('/api/pose/state');
    if (!s.active) return;
    ensureModal();
    currentPose = s.poseId;

    if (activeRound !== s.roundId) {
      activeRound = s.roundId;
      closedByUser = false; submitted = false; goodSince = 0;
      $('#pose3d-result').hidden = true;
    }

    const known = POSES[s.poseId];
    $('#pose3d-name').textContent = (known && known.name) || s.poseLabel || 'Pose';
    $('#pose3d-pose-hint').textContent = known ? known.hint + ' · Arrastra la figura para girarla.' : 'Recarga la página: esta pose es nueva.';

    if (!closedByUser) modal.classList.add('show');

    if (!views) {
      try { await ensureViews(); }
      catch (e) { console.error(e); $('#pose3d-hint').textContent = 'Tu móvil no puede mostrar 3D. Prueba con otro navegador.'; return; }
    }
    if (known) setTargetPose(s.poseId);

    if (s.winner) showWinner(s.winnerName, s.winner === player.slug);
  } catch (e) { console.debug('Pose state', e); }
}

function showWinner(name, mine) {
  if (!modal) return;
  const box = $('#pose3d-result');
  box.hidden = false;
  box.textContent = mine ? `🏆 ¡Has ganado! ${name} consigue +1 punto.` : `🏆 ${name} ha ganado esta ronda.`;
  $('#pose3d-feedback').textContent = 'La ronda ha terminado.';
  submitted = true; goodSince = 0;
}

// ---------------------------------------------------------------- cámara
async function startCamera() {
  const btn = $('#pose3d-start');
  btn.disabled = true; btn.textContent = 'Iniciando cámara…';
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
    video.srcObject = stream;
    await video.play();

    btn.textContent = 'Cargando el detector… (unos segundos la primera vez)';
    const vision = await import(MP_URL + '/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(MP_URL + '/wasm');
    const make = (delegate) => vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate }, runningMode: 'VIDEO', numPoses: 1,
    });
    try { detector = await make('GPU'); } catch { detector = await make('CPU'); }

    video.classList.add('on');
    $('#pose3d-hint').hidden = true;
    btn.textContent = 'Cámara activada';
    $('#pose3d-feedback').textContent = 'Colócate a unos 2 metros, de cuerpo entero frente a la cámara.';
    smooth = null; lastSeen = 0;
    if (!detecting) { detecting = true; requestAnimationFrame(detectLoop); }
  } catch (e) {
    console.error(e);
    stopCamera();
    btn.disabled = false; btn.textContent = '📷 Reintentar cámara';
    $('#pose3d-feedback').textContent = 'No se pudo iniciar. Permite el acceso a la cámara (hace falta HTTPS).';
  }
}

function stopCamera() {
  detecting = false;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (detector) { try { detector.close(); } catch {} detector = null; }
  if (video) { video.srcObject = null; video.classList.remove('on'); }
  if (modal) {
    $('#pose3d-hint').hidden = false;
    $('#pose3d-start').disabled = false; $('#pose3d-start').textContent = '📷 Activar cámara';
    $('#pose3d-meter-fill').style.width = '0%';
  }
  if (views) { views.me.rig.update(REST); views.me.rig.setState({}); }
}

// ---------------------------------------------------------------- detección
function detectLoop() {
  if (!detecting) return;
  requestAnimationFrame(detectLoop);
  if (!detector || !views || video.readyState < 2 || !modal.classList.contains('show')) return;
  if (video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;

  const now = performance.now();
  let out;
  try { out = detector.detectForVideo(video, now); } catch (e) { console.debug(e); return; }

  const world = out.worldLandmarks && out.worldLandmarks[0];
  const pj = world ? playerJoints(world) : null;
  const meter = $('#pose3d-meter-fill'), fb = $('#pose3d-feedback');

  if (!pj) {
    if (now - lastSeen > 600) {
      smooth = null; views.me.rig.update(REST); views.me.rig.setState({});
      meter.style.width = '0%';
      fb.textContent = 'No te veo. Aléjate hasta que se vean tus hombros y tus brazos.';
      goodSince = 0;
    }
    return;
  }
  lastSeen = now;

  smooth = smoothJoints(smooth, pj.J, 0.55);
  const hide = {};
  for (const [seg, [a, b]] of Object.entries(SEGS)) if (!smooth[a] || !smooth[b]) hide[seg] = true;
  views.me.rig.update(smooth, hide);

  if (!POSES[currentPose]) return;
  const ev = evaluate(currentPose, { J: smooth, vis: pj.vis });

  const state = {};
  for (const [seg, c] of Object.entries(ev.segs)) state[seg] = c >= OK ? 'ok' : 'bad';
  views.me.rig.setState(state);

  meter.style.width = Math.round((ev.ok ? ev.score : Math.min(ev.mean, OK - 0.01)) * 100) + '%';
  meter.classList.toggle('ok', ev.ok);
  fb.textContent = feedback(currentPose, ev);

  if (ev.ok) {
    if (!goodSince) goodSince = now;
    if (now - goodSince > HOLD_MS && !submitted) { submitted = true; claim(ev.score); }
  } else goodSince = 0;
}

async function claim(score) {
  player = getPlayer();
  if (!player?.slug) return;
  try {
    const r = await api('/api/pose/claim', { player: player.slug, poseId: currentPose, score: Math.round(score * 1000) / 1000 });
    showWinner(r.winnerName || 'Otro jugador', !!r.ok);
  } catch (e) {
    if (e.data?.error === 'taken') showWinner(e.data.winnerName || 'Otro jugador', false);
    else { submitted = false; $('#pose3d-feedback').textContent = 'No se pudo registrar. Sigue intentándolo.'; }
  }
}

window.addEventListener('beforeunload', () => { detecting = false; stream?.getTracks().forEach((t) => t.stop()); });

refresh();
setInterval(refresh, 2500);
