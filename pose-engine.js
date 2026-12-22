// ============================================================
//  POSE EN 3D · motor (sin pantalla, sin three.js)
//  - POSES: lista de poses. Para añadir una, copia una entrada.
//  - targetJoints(id): articulaciones del muñeco objetivo.
//  - playerJoints(worldLandmarks): articulaciones de la persona (MediaPipe).
//  - evaluate(id, joints): cuánto se parece la persona a la pose.
//
//  Espacio de coordenadas (igual que la escena 3D): x hacia la derecha de
//  la pantalla, y hacia arriba, z hacia quien mira. Es un ESPEJO: el brazo
//  "L" (izquierdo) es el que se ve a la izquierda de la pantalla, que es el
//  brazo izquierdo de la persona.
//  Ángulos: 0° = derecha, 90° = arriba, 180° = izquierda, -90° = abajo.
// ============================================================

export const OK = 0.82;            // umbral de acierto (el servidor exige lo mismo)
export const TOL_PLANAR = 32;      // grados de margen en poses "de frente"
export const TOL_3D = 42;          // grados de margen cuando hay profundidad
export const HOLD_MS = 650;        // tiempo que hay que mantener la pose

// proporciones del muñeco
const SHX = 0.34, SHY = 1.56, HIPX = 0.19, HIPY = 0.78;
const LEN = { LU: 0.31, LL: 0.30, RU: 0.31, RL: 0.30, LT: 0.33, LS: 0.33, RT: 0.33, RS: 0.33 };
export const SEGS = {
  LU: ["shL", "elL"], LL: ["elL", "wrL"], RU: ["shR", "elR"], RL: ["elR", "wrR"],
  LT: ["hipL", "knL"], LS: ["knL", "anL"], RT: ["hipR", "knR"], RS: ["knR", "anR"],
};
const SEG_KEYS = Object.keys(SEGS);

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const mid = (a, b) => mul(add(a, b), 0.5);
const len = (a) => Math.hypot(a[0], a[1], a[2]);

// D(ángulo, profundidad): segmento que apunta en ese ángulo de la pantalla
const D = (a, z = 0) => ({ t: "dir", a, z, v: norm([Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), z]) });
const KNEE = { t: "kneeUp" }, FWD = { t: "fwd" }, CROSS = { t: "cross" };

const HANG = { LU: D(-95), LL: D(-95), RU: D(-85), RL: D(-85) };
const STAND = { LT: D(-96), LS: D(-94), RT: D(-84), RS: D(-86) };

// s = tramos que se exigen · draw = hacia dónde apuntan los tramos que solo se dibujan
export const POSES = {
  t_pose:     { name: "Pose en T",               hint: "Brazos estirados a los lados, como un avión.",
                s: { LU: D(180), LL: D(180), RU: D(0), RL: D(0) } },
  left_up:    { name: "Brazo izquierdo arriba",  hint: "Levanta solo el brazo izquierdo, el derecho abajo.",
                s: { LU: D(95), LL: D(95), RU: D(-85), RL: D(-85) } },
  right_up:   { name: "Brazo derecho arriba",    hint: "Levanta solo el brazo derecho, el izquierdo abajo.",
                s: { LU: D(-95), LL: D(-95), RU: D(85), RL: D(85) } },
  both_up:    { name: "Los dos brazos arriba",   hint: "Los dos brazos rectos hacia arriba.",
                s: { LU: D(92), LL: D(92), RU: D(88), RL: D(88) } },
  crossed:    { name: "Brazos cruzados",         hint: "Cruza los brazos sobre el pecho.",
                s: { LL: CROSS, RL: CROSS },
                draw: { LU: [0.24, -0.22, 0.18], LL: [0.5, 0.02, 0.1], RU: [-0.24, -0.22, 0.3], RL: [-0.5, 0.02, 0.1] } },
  y_pose:     { name: "La Y",                    hint: "Brazos arriba y abiertos, formando una Y.",
                s: { LU: D(130), LL: D(130), RU: D(50), RL: D(50) } },
  goalpost:   { name: "Portería",                hint: "Brazos a los lados y antebrazos hacia arriba.",
                s: { LU: D(180), LL: D(90), RU: D(0), RL: D(90) } },
  dancer:     { name: "Bailarín",                hint: "Brazo izquierdo arriba y abierto, el derecho abajo y abierto.",
                s: { LU: D(135), LL: D(135), RU: D(-45), RL: D(-45) } },
  hips:       { name: "Manos en la cadera",      hint: "Codos hacia fuera y las manos en la cintura.",
                s: { LU: D(-120), LL: D(-50), RU: D(-60), RL: D(-130) } },
  t_up:       { name: "Una en T y otra arriba",  hint: "Brazo izquierdo en cruz y brazo derecho hacia arriba.",
                s: { LU: D(180), LL: D(180), RU: D(90), RL: D(90) } },
  star:       { name: "La estrella",             hint: "Brazos y piernas abiertos en forma de X. Que se te vean las piernas.",
                s: { LU: D(135), LL: D(135), RU: D(45), RL: D(45), LT: D(-132), LS: D(-132), RT: D(-48), RS: D(-48) } },
  flamingo_l: { name: "Flamenco: rodilla izquierda", hint: "Sube la rodilla izquierda hasta la cadera. Apóyate en la pierna derecha.",
                s: { LT: KNEE, RT: D(-88), RS: D(-88) }, draw: { LT: [0, 0.03, 1], LS: [0, -1, 0.15] } },
  flamingo_r: { name: "Flamenco: rodilla derecha",   hint: "Sube la rodilla derecha hasta la cadera. Apóyate en la pierna izquierda.",
                s: { RT: KNEE, LT: D(-92), LS: D(-92) }, draw: { RT: [0, 0.03, 1], RS: [0, -1, 0.15] } },
  zombie:     { name: "Zombi",                   hint: "Los dos brazos estirados hacia la cámara.",
                s: { LU: FWD, LL: FWD, RU: FWD, RL: FWD },
                draw: { LU: [-0.05, 0.03, 1], LL: [-0.03, 0.02, 1], RU: [0.05, 0.03, 1], RL: [0.03, 0.02, 1] } },
};
export const POSE_IDS = Object.keys(POSES);

const SEG_TEXT = {
  LU: "tu brazo izquierdo", LL: "tu antebrazo izquierdo", RU: "tu brazo derecho", RL: "tu antebrazo derecho",
  LT: "tu muslo izquierdo", LS: "tu pierna izquierda", RT: "tu muslo derecho", RS: "tu pierna derecha",
};

// ---------- muñeco objetivo ----------
function dirOf(seg, spec) {
  if (spec.t === "dir") return spec.v;
  if (spec.t === "fwd") return [seg[0] === "L" ? -0.05 : 0.05, 0.03, 1];
  if (spec.t === "kneeUp") return [0, 0.03, 1];
  return null;
}

export function targetJoints(id) {
  const p = POSES[id];
  const dirs = {};
  for (const [k, spec] of Object.entries({ ...HANG, ...STAND })) dirs[k] = spec.v;
  if (p) {
    for (const [k, spec] of Object.entries(p.s)) { const d = dirOf(k, spec); if (d) dirs[k] = d; }
    for (const [k, v] of Object.entries(p.draw || {})) dirs[k] = norm(v);
  }
  const J = {
    head: [0, 2.03, 0], neck: [0, 1.72, 0], chest: [0, SHY, 0], pelvis: [0, HIPY + 0.02, 0],
    shL: [-SHX, SHY, 0], shR: [SHX, SHY, 0], hipL: [-HIPX, HIPY, 0], hipR: [HIPX, HIPY, 0],
  };
  const limb = (a, b, c, k1, k2) => {          // a -> b -> c con las direcciones k1 y k2
    J[b] = add(J[a], mul(norm(dirs[k1]), LEN[k1]));
    J[c] = add(J[b], mul(norm(dirs[k2]), LEN[k2]));
  };
  limb("shL", "elL", "wrL", "LU", "LL"); limb("shR", "elR", "wrR", "RU", "RL");
  limb("hipL", "knL", "anL", "LT", "LS"); limb("hipR", "knR", "anR", "RT", "RS");
  return J;
}

// ---------- persona (MediaPipe worldLandmarks, en metros) ----------
// Devuelve las articulaciones en el espacio del muñeco (espejo, y arriba, z hacia la cámara).
export function playerJoints(w) {
  if (!w || w.length < 29) return null;
  const v = (i) => (w[i].visibility ?? 1);
  if (v(11) < 0.5 || v(12) < 0.5) return null;
  const P = (i) => [-w[i].x, -w[i].y, -w[i].z];
  const shM = mid(P(11), P(12));
  const sw = len(sub(P(11), P(12))) || 0.38;
  const hipsSeen = v(23) > 0.4 && v(24) > 0.4;
  const pel = hipsSeen ? mid(P(23), P(24)) : add(shM, [0, -1.3 * sw, 0]);
  const k = (2 * SHX) / sw;
  const M = (p) => add(mul(sub(p, pel), k), [0, HIPY, 0]);
  const J = {}, vis = {};
  const put = (name, i, min = 0.4) => { vis[name] = v(i); if (v(i) >= min) J[name] = M(P(i)); };
  put("shL", 11, 0.5); put("shR", 12, 0.5);
  put("elL", 13); put("elR", 14); put("wrL", 15); put("wrR", 16);
  put("hipL", 23); put("hipR", 24); put("knL", 25); put("knR", 26); put("anL", 27); put("anR", 28);
  if (!J.hipL) J.hipL = add(M(pel), [-HIPX, 0, 0]);
  if (!J.hipR) J.hipR = add(M(pel), [HIPX, 0, 0]);
  J.chest = mid(J.shL, J.shR);
  J.pelvis = mid(J.hipL, J.hipR);
  const up = norm(sub(J.chest, J.pelvis));
  J.neck = add(J.chest, mul(up, 0.16));
  if (v(7) > 0.4 && v(8) > 0.4) J.head = M(mid(P(7), P(8)));
  else if (v(0) > 0.4) J.head = add(M(P(0)), mul(up, 0.05));
  else J.head = add(J.chest, mul(up, 0.47));
  return { J, vis };
}

// suaviza los saltos entre fotogramas
export function smoothJoints(prev, next, a = 0.55) {
  if (!prev) return next;
  const out = {};
  for (const [k, p] of Object.entries(next)) out[k] = prev[k] ? add(mul(prev[k], 1 - a), mul(p, a)) : p;
  return out;
}

// ---------- comparación ----------
const softAt = (v, thr, span) => v >= thr ? Math.min(1, OK + (1 - OK) * (v - thr) / span) : Math.max(0, OK + OK * (v - thr) / (2 * span));
const band = (v, lo, hi, span) => Math.min(softAt(v, lo, span), softAt(-v, -hi, span));
const closeness = (diff, tol) => diff <= tol ? 1 - (1 - OK) * diff / tol : Math.max(0, OK * (1 - (diff - tol) / tol));
const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180) ;
const isHangingForearm = (seg, spec) => (seg === "LL" || seg === "RL") && spec.t === "dir" && spec.a < -50 && spec.a > -130;

const MISSING = -1;                       // el tramo no se ve en cámara
function segScore(seg, spec, J, vis) {
  const [A, B] = SEGS[seg];
  if (spec.t === "cross") {
    const sideSign = seg === "LL" ? 1 : -1;
    const wr = J[B]; if (!wr || (vis[B] ?? 1) < 0.4) return MISSING;
    const sw = 2 * SHX, torso = J.chest[1] - J.pelvis[1] || 0.78;
    const cx = sideSign * (wr[0] - J.chest[0]) / sw;          // cuánto pasa la muñeca de la línea central
    const vy = (J.chest[1] - wr[1]) / torso;                  // 0 = altura de hombros, 1 = cadera
    return Math.min(softAt(cx, 0.05, 0.25), band(vy, 0.05, 0.8, 0.2));
  }
  if (!J[A] || !J[B] || (vis[A] ?? 1) < 0.4 || (vis[B] ?? 1) < 0.4) return isHangingForearm(seg, spec) ? null : MISSING;
  const d = sub(J[B], J[A]), l = len(d);
  if (l < 1e-6) return 0;
  if (spec.t === "fwd") return softAt(d[2] / l, 0.7, 0.25);
  if (spec.t === "kneeUp") return softAt(d[1] / l, -0.4, 0.3);
  if (Math.abs(spec.z) < 0.3) {                                // pose "de frente": solo cuenta el plano de la pantalla
    if (Math.hypot(d[0], d[1]) < 0.35 * l) return closeness(90, TOL_PLANAR);   // apunta hacia la cámara
    const diff = angDiff((Math.atan2(d[1], d[0]) * 180) / Math.PI, spec.a);
    return closeness(diff, TOL_PLANAR);
  }
  const t = spec.v, dot = (d[0] * t[0] + d[1] * t[1] + d[2] * t[2]) / l;
  return closeness((Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI, TOL_3D);
}

// pj = salida de playerJoints (o con J ya suavizado). Devuelve:
// { ok, score (0-1, ≥0.82 = acierto), segs: {LU: 0.93, ...}, worst }
export function evaluate(id, pj) {
  const p = POSES[id], out = { ok: false, score: 0, mean: 0, segs: {}, missing: {}, worst: null };
  if (!p || !pj) return out;
  let min = 1;
  for (const [seg, spec] of Object.entries(p.s)) {
    let c = segScore(seg, spec, pj.J, pj.vis);
    if (c === null) continue;
    if (c === MISSING) { out.missing[seg] = true; c = 0; }
    if (!Number.isFinite(c)) c = 0;                 // un valor roto nunca cuenta como acierto
    out.segs[seg] = c;
    if (c < min) { min = c; out.worst = seg; }
  }
  if (!Object.keys(out.segs).length) return out;
  const vals = Object.values(out.segs);
  out.mean = vals.reduce((a, b) => a + b, 0) / vals.length;   // para el medidor (da progreso aunque falle un tramo)
  out.score = min;
  out.ok = min >= OK;
  return out;
}

export function feedback(id, ev) {
  if (ev.ok) return "¡Perfecto! Mantén la pose…";
  const spec = POSES[id] && POSES[id].s[ev.worst];
  if (!spec || !ev.worst) return "Ajusta tu postura para copiar la figura.";
  if (ev.missing && ev.missing[ev.worst]) return "No veo " + SEG_TEXT[ev.worst] + ". Aléjate para salir entero.";
  if (spec.t === "kneeUp") return "Sube más la rodilla " + (ev.worst === "LT" ? "izquierda" : "derecha") + ".";
  if (spec.t === "fwd") return "Estira " + SEG_TEXT[ev.worst] + " hacia la cámara.";
  if (spec.t === "cross") return "Cruza más " + SEG_TEXT[ev.worst] + " sobre el pecho.";
  return "Ajusta " + SEG_TEXT[ev.worst] + ".";
}

// ---------- ayudas para las pruebas ----------
export { SEG_KEYS };
