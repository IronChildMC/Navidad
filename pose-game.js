
import { API_URL } from './api.js';

const getPlayer = () => {
  try {
    return JSON.parse(localStorage.getItem('navidad-player') || 'null');
  } catch {
    return null;
  }
};

let player = getPlayer();

const POSE_NAMES = {
  t_pose: 'Pose en T',
  left_up: 'Brazo izquierdo arriba',
  right_up: 'Brazo derecho arriba',
  both_up: 'Los dos brazos arriba',
  crossed: 'Brazos cruzados'
};

// Colores compartidos entre el maniquí y la cámara.
const COLORS = {
  head: '#FFD166',
  neck: '#F4A261',
  torso: '#38BDF8',
  pelvis: '#A78BFA',
  leftUpper: '#34D399',
  leftLower: '#10B981',
  rightUpper: '#FB923C',
  rightLower: '#F97316',
  leftHand: '#6EE7B7',
  rightHand: '#FDBA74',
  leftThigh: '#818CF8',
  rightThigh: '#C084FC',
  leftLeg: '#6366F1',
  rightLeg: '#A855F7',
  feet: '#F472B6'
};

const HEX = Object.fromEntries(
  Object.entries(COLORS).map(([k, v]) => [
    k,
    parseInt(v.slice(1), 16)
  ])
);

let modal, video, canvas, ctx, detector, stream;
let currentPose = null;
let loop = false;
let submitted = false;
let goodSince = 0;
let closedByUser = false;
let activeRound = null;
let renderedPose = null;

let avatarRenderer = null;
let avatarScene = null;
let avatarCamera = null;
let avatarGroup = null;
let threeLib = null;
let avatarAnimationId = 0;

function figure() {
  return '<canvas id="pose3d-avatar"></canvas>';
}

async function init3DAvatar(pose) {
  if (renderedPose === pose && avatarRenderer) return;

  renderedPose = pose;

  const host = modal.querySelector('#pose3d-figure');
  host.innerHTML = figure();

  const T = threeLib || (
    threeLib = await import(
      'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js'
    )
  );

  if (avatarRenderer) {
    avatarRenderer.dispose();
    avatarRenderer = null;
  }

  const animationId = ++avatarAnimationId;

  avatarScene = new T.Scene();
  avatarScene.background = new T.Color(0x193329);

  avatarCamera = new T.PerspectiveCamera(35, 1, 0.1, 100);
  avatarCamera.position.set(0, 1.25, 5.4);
  avatarCamera.lookAt(0, 1.05, 0);

  avatarRenderer = new T.WebGLRenderer({
    canvas: host.querySelector('canvas'),
    antialias: true,
    alpha: false
  });

  avatarRenderer.setPixelRatio(
    Math.min(devicePixelRatio || 1, 2)
  );

  avatarRenderer.outputColorSpace = T.SRGBColorSpace;

  avatarScene.add(
    new T.HemisphereLight(0xffffff, 0x263c32, 2.1)
  );

  const light = new T.DirectionalLight(0xffe6b5, 2.3);
  light.position.set(-3, 5, 5);
  avatarScene.add(light);

  avatarGroup = new T.Group();
  avatarScene.add(avatarGroup);

  const materials = {};

  for (const [name, color] of Object.entries(HEX)) {
    materials[name] = new T.MeshStandardMaterial({
      color,
      roughness: 0.43,
      metalness: 0.04
    });
  }

  const jointMaterial = new T.MeshStandardMaterial({
    color: 0xffe6aa,
    roughness: 0.4
  });

  function sphere(position, radius, material) {
    const mesh = new T.Mesh(
      new T.SphereGeometry(radius, 20, 16),
      material
    );

    mesh.position.set(...position);
    avatarGroup.add(mesh);
    return mesh;
  }

  function segment(a, b, radius, material) {
    const A = new T.Vector3(...a);
    const B = new T.Vector3(...b);

    const direction = new T.Vector3()
      .subVectors(B, A);

    const length = direction.length();

    if (length < 0.001) return;

    const mesh = new T.Mesh(
      new T.CylinderGeometry(
        radius * 0.88,
        radius,
        length,
        20
      ),
      material
    );

    mesh.position.copy(A)
      .add(B)
      .multiplyScalar(0.5);

    mesh.quaternion.setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      direction.normalize()
    );

    avatarGroup.add(mesh);

    sphere(a, radius, material);
    sphere(b, radius * 0.9, material);
  }

  // Cuerpo principal.
  const head = [0, 2.03, 0];
  const neck = [0, 1.72, 0];

  const shoulderL = [-0.34, 1.56, 0];
  const shoulderR = [0.34, 1.56, 0];

  const hipL = [-0.19, 0.78, 0];
  const hipR = [0.19, 0.78, 0];
  const hipCenter = [0, 0.82, 0];

  // Cabeza y cuello.
  sphere(head, 0.22, materials.head);
  segment(head, neck, 0.075, materials.neck);

  // Torso con forma de bloque redondeado.
  const torsoGeometry = new T.CapsuleGeometry(
    0.19,
    0.48,
    6,
    16
  );

  const torso = new T.Mesh(
    torsoGeometry,
    materials.torso
  );

  torso.position.set(0, 1.32, 0);
  avatarGroup.add(torso);

  sphere(shoulderL, 0.105, materials.torso);
  sphere(shoulderR, 0.105, materials.torso);

  // Pelvis.
  const pelvis = new T.Mesh(
    new T.BoxGeometry(0.44, 0.20, 0.20),
    materials.pelvis
  );

  pelvis.position.set(0, 0.82, 0);
  avatarGroup.add(pelvis);

  sphere(hipL, 0.10, materials.pelvis);
  sphere(hipR, 0.10, materials.pelvis);

  // Posiciones de los brazos según la pose.
  let handL, handR;

  if (pose === 't_pose') {
    handL = [-0.94, 1.56, 0];
    handR = [0.94, 1.56, 0];
  } else if (pose === 'left_up') {
    handL = [-0.62, 2.18, 0];
    handR = [0.94, 1.56, 0];
  } else if (pose === 'right_up') {
    handL = [-0.94, 1.56, 0];
    handR = [0.62, 2.18, 0];
  } else if (pose === 'both_up') {
    handL = [-0.58, 2.22, 0];
    handR = [0.58, 2.22, 0];
  } else {
    handL = [0.30, 1.13, 0.28];
    handR = [-0.30, 1.13, 0.28];
  }

  const elbowL = pose === 'crossed'
    ? [-0.02, 1.34, 0.23]
    : [-0.56, (shoulderL[1] + handL[1]) / 2, 0];

  const elbowR = pose === 'crossed'
    ? [0.02, 1.34, 0.23]
    : [0.56, (shoulderR[1] + handR[1]) / 2, 0];

  // Brazo izquierdo.
  segment(
    shoulderL,
    elbowL,
    0.085,
    materials.leftUpper
  );

  segment(
    elbowL,
    handL,
    0.065,
    materials.leftLower
  );

  sphere(handL, 0.09, materials.leftHand);

  // Brazo derecho.
  segment(
    shoulderR,
    elbowR,
    0.085,
    materials.rightUpper
  );

  segment(
    elbowR,
    handR,
    0.065,
    materials.rightLower
  );

  sphere(handR, 0.09, materials.rightHand);

  // Piernas.
  const kneeL = [-0.25, 0.45, 0];
  const kneeR = [0.25, 0.45, 0];

  const ankleL = [-0.25, 0.12, 0];
  const ankleR = [0.25, 0.12, 0];

  segment(hipL, kneeL, 0.105, materials.leftThigh);
  segment(kneeL, ankleL, 0.075, materials.leftLeg);

  segment(hipR, kneeR, 0.105, materials.rightThigh);
  segment(kneeR, ankleR, 0.075, materials.rightLeg);

  // Pies.
  sphere(ankleL, 0.085, materials.feet);
  sphere(ankleR, 0.085, materials.feet);

  const footL = new T.Mesh(
    new T.BoxGeometry(0.18, 0.09, 0.30),
    materials.feet
  );

  footL.position.set(-0.25, 0.065, 0.10);
  avatarGroup.add(footL);

  const footR = footL.clone();
  footR.position.x = 0.25;
  avatarGroup.add(footR);

  // Ajustar tamaño.
  const resize = () => {
    if (!avatarRenderer || !host.isConnected) return;

    const w = Math.max(120, host.clientWidth);
    const h = Math.max(160, host.clientHeight);

    avatarRenderer.setSize(w, h, false);
    avatarCamera.aspect = w / h;
    avatarCamera.updateProjectionMatrix();
  };

  resize();

  if (window.ResizeObserver) {
    new ResizeObserver(resize).observe(host);
  }

  const animate = (t) => {
    if (
      !avatarRenderer ||
      animationId !== avatarAnimationId
    ) return;

    avatarGroup.rotation.y =
      -0.12 + Math.sin(t * 0.00055) * 0.10;

    avatarRenderer.render(avatarScene, avatarCamera);
    requestAnimationFrame(animate);
  };

  requestAnimationFrame(animate);
}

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

        <section class="pose3d-target">
          <h3>POSE OBJETIVO</h3>
          <div id="pose3d-figure"></div>
          <b id="pose3d-name">Preparando…</b>
        </section>

        <section class="pose3d-camera">
          <h3>TU CÁMARA</h3>

          <div class="pose3d-video">
            <video id="pose3d-video" playsinline muted></video>
            <canvas id="pose3d-canvas"></canvas>

            <div class="pose3d-camera-hint" id="pose3d-hint">
              Pulsa «Activar cámara» para empezar
            </div>
          </div>

          <button class="gold" id="pose3d-start">
            📷 Activar cámara
          </button>

          <div class="pose3d-meter">
            <i id="pose3d-meter-fill"></i>
          </div>

          <p id="pose3d-feedback">
            La cámara solo se procesa en tu dispositivo.
          </p>
        </section>

      </div>

      <div class="pose3d-result" id="pose3d-result" hidden></div>
    </div>
  `;

  document.body.append(modal);

  video = modal.querySelector('video');
  canvas = modal.querySelector('canvas');
  ctx = canvas.getContext('2d');

  modal.querySelector('.pose3d-close').onclick = () => {
    closedByUser = true;
    modal.classList.remove('show');
  };

  modal.querySelector('#pose3d-start').onclick = startCamera;
}

async function api(path, body) {
  const res = await fetch(API_URL + path, {
    method: body ? 'POST' : 'GET',
    headers: body
      ? { 'content-type': 'application/json' }
      : {},
    body: body ? JSON.stringify(body) : undefined
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw Object.assign(
      new Error(data.error || 'Error'),
      { data, status: res.status }
    );
  }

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
      closedByUser = false;
      submitted = false;
      goodSince = 0;

      modal.querySelector('#pose3d-result').hidden = true;
    }

    modal.querySelector('#pose3d-name').textContent =
      s.poseLabel || POSE_NAMES[s.poseId];

    if (renderedPose !== s.poseId) {
      init3DAvatar(s.poseId).catch(e => {
        console.error(e);

        modal.querySelector('#pose3d-figure').textContent =
          'No se pudo cargar el modelo 3D.';
      });
    }

    if (!closedByUser) {
      modal.classList.add('show');
    }

    if (s.winner) {
      showWinner(
        s.winnerName,
        s.winner === player.slug
      );
    }
  } catch (e) {
    console.debug('Pose state', e);
  }
}

function showWinner(name, mine) {
  if (!modal) return;

  const box = modal.querySelector('#pose3d-result');

  box.hidden = false;

  box.textContent = mine
    ? `🏆 ¡Has ganado! ${name} consigue +1 punto.`
    : `🏆 ${name} ha ganado esta ronda.`;

  modal.querySelector('#pose3d-feedback').textContent =
    'La ronda ha terminado.';
}

async function startCamera() {
  const btn = modal.querySelector('#pose3d-start');

  btn.disabled = true;
  btn.textContent = 'Iniciando cámara…';

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 }
      },
      audio: false
    });

    video.srcObject = stream;
    await video.play();

    const vision = await import(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14'
    );

    const fileset = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
    );

    detector = await vision.PoseLandmarker.createFromOptions(
      fileset,
      {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
          delegate: 'GPU'
        },
        runningMode: 'VIDEO',
        numPoses: 1
      }
    );

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    modal.querySelector('#pose3d-hint').hidden = true;

    btn.textContent = 'Cámara activada';

    modal.querySelector('#pose3d-feedback').textContent =
      'Colócate de cuerpo entero frente a la cámara.';

    if (!loop) {
      loop = true;
      requestAnimationFrame(detectLoop);
    }
  } catch (e) {
    console.error(e);

    btn.disabled = false;
    btn.textContent = '📷 Reintentar cámara';

    modal.querySelector('#pose3d-feedback').textContent =
      'No se pudo iniciar. Permite el acceso a la cámara y usa HTTPS.';
  }
}

function calcScore(lm, pose) {
  const ids = [11, 12, 13, 14, 15, 16, 23, 24];

  if (ids.some(i => !lm[i] || lm[i].visibility < 0.45)) {
    return 0;
  }

  const L = lm[11];
  const R = lm[12];

  const LW = lm[15];
  const RW = lm[16];

  const mid = (L.y + R.y) / 2;
  const span = Math.max(0.12, Math.abs(R.x - L.x));

  const near = (a, b, t) =>
    Math.max(0, 1 - Math.abs(a - b) / t);

  if (pose === 't_pose') {
    return (
      near(LW.y, mid, 0.16) +
      near(RW.y, mid, 0.16) +
      Math.min(1, Math.abs(LW.x - L.x) / (span * 0.9)) +
      Math.min(1, Math.abs(RW.x - R.x) / (span * 0.9))
    ) / 4;
  }

  if (pose === 'left_up') {
    return (
      Math.max(0, Math.min(1, (mid - LW.y) / 0.35)) +
      near(RW.y, mid, 0.2) +
      Math.min(1, Math.abs(LW.x - L.x) / (span * 0.6))
    ) / 3;
  }

  if (pose === 'right_up') {
    return (
      Math.max(0, Math.min(1, (mid - RW.y) / 0.35)) +
      near(LW.y, mid, 0.2) +
      Math.min(1, Math.abs(RW.x - R.x) / (span * 0.6))
    ) / 3;
  }

  if (pose === 'both_up') {
    return (
      Math.max(0, Math.min(1, (mid - LW.y) / 0.35)) +
      Math.max(0, Math.min(1, (mid - RW.y) / 0.35))
    ) / 2;
  }

  if (pose === 'crossed') {
    return (
      near(LW.x, R.x, 0.22) +
      near(RW.x, L.x, 0.22) +
      near(LW.y, RW.y, 0.22)
    ) / 3;
  }

  return 0;
}

// Dibuja una pieza corporal gruesa y redondeada.
function drawPart(lm, a, b, color, width) {
  const A = lm[a];
  const B = lm[b];

  if (
    !A || !B ||
    A.visibility < 0.25 ||
    B.visibility < 0.25
  ) return;

  const x1 = A.x * canvas.width;
  const y1 = A.y * canvas.height;
  const x2 = B.x * canvas.width;
  const y2 = B.y * canvas.height;

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);

  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Borde oscuro para separar visualmente las piezas.
  ctx.beginPath();
  ctx.arc(x1, y1, width / 2, 0, Math.PI * 2);
  ctx.arc(x2, y2, width / 2, 0, Math.PI * 2);

  ctx.fillStyle = color;
  ctx.fill();
}

function drawJoint(lm, index, color, radius = 9) {
  const p = lm[index];

  if (!p || p.visibility < 0.25) return;

  const x = p.x * canvas.width;
  const y = p.y * canvas.height;

  ctx.beginPath();
  ctx.arc(x, y, radius + 2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,.65)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawCameraBody(lm) {
  const width = Math.max(
    9,
    Math.min(canvas.width, canvas.height) * 0.027
  );

  // Torso: forma rellena entre hombros y caderas.
  const points = [11, 12, 24, 23].map(i => lm[i]);

  if (points.every(p => p && p.visibility > 0.25)) {
    ctx.beginPath();

    ctx.moveTo(
      points[0].x * canvas.width,
      points[0].y * canvas.height
    );

    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(
        points[i].x * canvas.width,
        points[i].y * canvas.height
      );
    }

    ctx.closePath();

    ctx.fillStyle = COLORS.torso;
    ctx.globalAlpha = 0.76;
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  // Cuello.
  drawPart(lm, 11, 12, COLORS.neck, width * 0.55);

  // Brazos izquierdos y derechos.
  drawPart(lm, 11, 13, COLORS.leftUpper, width);
  drawPart(lm, 13, 15, COLORS.leftLower, width * 0.85);

  drawPart(lm, 12, 14, COLORS.rightUpper, width);
  drawPart(lm, 14, 16, COLORS.rightLower, width * 0.85);

  // Piernas.
  drawPart(lm, 23, 25, COLORS.leftThigh, width * 1.15);
  drawPart(lm, 25, 27, COLORS.leftLeg, width);

  drawPart(lm, 24, 26, COLORS.rightThigh, width * 1.15);
  drawPart(lm, 26, 28, COLORS.rightLeg, width);

  // Pies.
  drawPart(lm, 27, 31, COLORS.feet, width * 0.75);
  drawPart(lm, 28, 32, COLORS.feet, width * 0.75);

  // Articulaciones.
  drawJoint(lm, 11, COLORS.torso);
  drawJoint(lm, 12, COLORS.torso);

  drawJoint(lm, 13, COLORS.leftUpper);
  drawJoint(lm, 14, COLORS.rightUpper);

  drawJoint(lm, 15, COLORS.leftHand);
  drawJoint(lm, 16, COLORS.rightHand);

  drawJoint(lm, 23, COLORS.pelvis);
  drawJoint(lm, 24, COLORS.pelvis);

  drawJoint(lm, 25, COLORS.leftThigh);
  drawJoint(lm, 26, COLORS.rightThigh);

  drawJoint(lm, 27, COLORS.leftLeg);
  drawJoint(lm, 28, COLORS.rightLeg);

  // Cabeza aproximada a partir de la nariz y los hombros.
  const nose = lm[0];
  const shoulderL = lm[11];
  const shoulderR = lm[12];

  if (
    nose &&
    shoulderL &&
    shoulderR &&
    nose.visibility > 0.25
  ) {
    const cx = (
      shoulderL.x + shoulderR.x
    ) / 2 * canvas.width;

    const cy = nose.y * canvas.height;

    const headRadius = Math.max(
      12,
      Math.abs(
        shoulderR.x - shoulderL.x
      ) * canvas.width * 0.19
    );

    ctx.beginPath();
    ctx.arc(cx, cy, headRadius, 0, Math.PI * 2);

    ctx.fillStyle = COLORS.head;
    ctx.fill();

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
}

function detectLoop() {
  if (!loop || !detector || video.readyState < 2) {
    requestAnimationFrame(detectLoop);
    return;
  }

  const now = performance.now();

  const out = detector.detectForVideo(video, now);

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const lm = out.landmarks?.[0];
  let score = 0;

  if (lm) {
    drawCameraBody(lm);
    score = calcScore(lm, currentPose);
  }

  modal.querySelector('#pose3d-meter-fill').style.width =
    Math.round(score * 100) + '%';

  modal.querySelector('#pose3d-feedback').textContent =
    score >= 0.82
      ? '¡Perfecto! Mantén la pose…'
      : lm
        ? 'Ajusta tus brazos y piernas para copiar la figura.'
        : 'No detecto tu cuerpo entero. Aléjate un poco.';

  if (score >= 0.82) {
    if (!goodSince) goodSince = now;

    if (now - goodSince > 650 && !submitted) {
      submitted = true;
      claim(score);
    }
  } else {
    goodSince = 0;
  }

  requestAnimationFrame(detectLoop);
}

async function claim(score) {
  player = getPlayer();

  if (!player?.slug) return;

  try {
    const r = await api('/api/pose/claim', {
      player: player.slug,
      poseId: currentPose,
      score
    });

    if (r.ok) {
      showWinner(r.winnerName, true);
    } else {
      showWinner(r.winnerName || 'Otro jugador', false);
    }
  } catch (e) {
    if (e.data?.error === 'taken') {
      showWinner(e.data.winnerName || 'Otro jugador', false);
    } else {
      submitted = false;

      modal.querySelector('#pose3d-feedback').textContent =
        'No se pudo registrar. Sigue intentándolo.';
    }
  }
}

window.addEventListener('beforeunload', () => {
  loop = false;

  stream?.getTracks().forEach(t => t.stop());

  if (avatarRenderer) {
    avatarRenderer.dispose();
  }
});

refresh();
setInterval(refresh, 2500);
