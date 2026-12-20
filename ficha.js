// Detección de la ficha "+1 navideño" dentro de una foto.
// Método: rasgos ORB + homografía (RANSAC) con OpenCV.js, y luego se "endereza" la zona
// encontrada y se compara con la ficha original (color/forma) para evitar falsos positivos.

export const OPENCV_URL = "https://cdn.jsdelivr.net/npm/@techstark/opencv-js@5.0.0-release.1/dist/opencv.js";
export const TEMPLATE_URL = new URL("./ficha.png", import.meta.url).href;
const TPL = 320;      // tamaño al que se reduce la ficha de referencia
const CMP = 48;       // tamaño para comparar color/forma
const MIN_INLIERS = 10;
const MIN_NCC = 0.6;

let cvPromise = null;
export function loadOpenCV() {
  return (cvPromise ||= new Promise((resolve, reject) => {
    const done = () => {
      const c = window.cv;
      if (c && c.Mat) return resolve(c);
      if (c && typeof c.then === "function") return c.then((m) => resolve(m && m.Mat ? m : window.cv), reject);
      if (c) { c.onRuntimeInitialized = () => resolve(window.cv); return; }
      reject(new Error("OpenCV no disponible"));
    };
    const s = document.createElement("script");
    s.src = OPENCV_URL; s.async = true; s.onload = done;
    s.onerror = () => { cvPromise = null; reject(new Error("No se pudo cargar OpenCV")); };
    document.head.appendChild(s);
  }));
}

function ncc(a, b) {
  let ma = 0, mb = 0; const n = a.length;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
  return num / (Math.sqrt(da * db) + 1e-6);
}

function convex(p) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[i], b = p[(i + 1) % 4], c = p[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (z === 0) return false;
    if (sign === 0) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

// Reduce+suaviza un Mat RGBA a CMPxCMP y lo devuelve como Float32Array (RGB)
function smallVec(cv, rgba) {
  const rgb = new cv.Mat(), sm = new cv.Mat();
  cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
  cv.resize(rgb, sm, new cv.Size(CMP, CMP), 0, 0, cv.INTER_AREA);
  cv.GaussianBlur(sm, sm, new cv.Size(0, 0), 1.2);
  const out = Float32Array.from(sm.data);
  rgb.delete(); sm.delete();
  return out;
}

let tplCache = null;
function prepareTemplate(cv, tplRGBA) {
  if (tplCache) return tplCache;
  const gray = new cv.Mat();
  cv.cvtColor(tplRGBA, gray, cv.COLOR_RGBA2GRAY);
  const orb = new cv.ORB(2000, 1.2, 10);
  const kp = new cv.KeyPointVector(), des = new cv.Mat();
  orb.detectAndCompute(gray, new cv.Mat(), kp, des);
  const pts = []; for (let i = 0; i < kp.size(); i++) pts.push([kp.get(i).pt.x, kp.get(i).pt.y]);
  gray.delete(); orb.delete(); kp.delete();
  return (tplCache = { des, pts, vec: smallVec(cv, tplRGBA) });
}

/**
 * @param cv       OpenCV.js
 * @param srcRGBA  cv.Mat RGBA de la foto (lado máximo recomendado ~1280)
 * @param tplRGBA  cv.Mat RGBA de la ficha (TPL x TPL)
 * @returns {{found:boolean, inliers:number, ncc:number}}
 */
export function matchFicha(cv, srcRGBA, tplRGBA) {
  const t = prepareTemplate(cv, tplRGBA);
  const res = { found: false, inliers: 0, ncc: 0 };
  const gray = new cv.Mat(), orb = new cv.ORB(2000, 1.2, 10);
  const kp = new cv.KeyPointVector(), des = new cv.Mat(), toDelete = [gray, orb, kp, des];
  try {
    cv.cvtColor(srcRGBA, gray, cv.COLOR_RGBA2GRAY);
    orb.detectAndCompute(gray, new cv.Mat(), kp, des);
    if (kp.size() < 8) return res;

    const bf = new cv.BFMatcher(cv.NORM_HAMMING, false); toDelete.push(bf);
    const mv = new cv.DMatchVectorVector(); toDelete.push(mv);
    bf.knnMatch(t.des, des, mv, 2);

    const A = [], B = [];
    for (let i = 0; i < mv.size(); i++) {
      const m = mv.get(i);
      if (m.size() < 2) continue;
      const m0 = m.get(0), m1 = m.get(1);
      if (m0.distance < 0.8 * m1.distance) {
        A.push(t.pts[m0.queryIdx][0], t.pts[m0.queryIdx][1]);
        const q = kp.get(m0.trainIdx).pt; B.push(q.x, q.y);
      }
    }
    const n = A.length / 2;
    if (n < 8) return res;

    const matA = cv.matFromArray(n, 1, cv.CV_32FC2, A), matB = cv.matFromArray(n, 1, cv.CV_32FC2, B);
    const mask = new cv.Mat(); toDelete.push(matA, matB, mask);
    const H = cv.findHomography(matA, matB, cv.RANSAC, 4.0, mask);
    toDelete.push(H);
    if (!H || H.empty()) return res;
    let inl = 0; for (let i = 0; i < mask.data.length; i++) if (mask.data[i]) inl++;
    res.inliers = inl;
    if (inl < MIN_INLIERS) return res;

    // geometría: cuadrilátero convexo, tamaño razonable, no demasiado deforme
    const h = H.data64F, W = TPL;
    const proj = [[0, 0], [W, 0], [W, W], [0, W]].map(([x, y]) => {
      const d = h[6] * x + h[7] * y + h[8];
      return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d];
    });
    if (!convex(proj)) return res;
    let area = 0; for (let i = 0; i < 4; i++) { const a = proj[i], b = proj[(i + 1) % 4]; area += a[0] * b[1] - b[0] * a[1]; }
    area = Math.abs(area) / 2;
    const imgArea = srcRGBA.cols * srcRGBA.rows;
    if (area < imgArea * 0.002 || area > imgArea * 0.9) return res;
    const edges = proj.map((p, i) => Math.hypot(p[0] - proj[(i + 1) % 4][0], p[1] - proj[(i + 1) % 4][1]));
    if (Math.max(...edges) / Math.max(Math.min(...edges), 1e-6) > 2.5) return res;

    // enderezar la zona y compararla con la ficha original
    const Hinv = H.inv(cv.DECOMP_LU); toDelete.push(Hinv);
    const rect = new cv.Mat(); toDelete.push(rect);
    cv.warpPerspective(srcRGBA, rect, Hinv, new cv.Size(TPL, TPL));
    res.ncc = ncc(smallVec(cv, rect), t.vec);
    res.found = res.ncc >= MIN_NCC;
    return res;
  } finally {
    toDelete.forEach((o) => { try { o.delete(); } catch {} });
  }
}

// ---------- uso en el navegador ----------
let tplMat = null;
function imgToMat(cv, source, w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d").drawImage(source, 0, 0, w, h);
  return cv.matFromImageData(c.getContext("2d").getImageData(0, 0, w, h));
}

export async function detectFichaInCanvas(canvas) {
  const cv = await loadOpenCV();
  if (!tplMat) {
    const img = new Image(); img.src = TEMPLATE_URL; await img.decode();
    tplMat = imgToMat(cv, img, TPL, TPL);
  }
  const k = Math.min(1, 1280 / Math.max(canvas.width, canvas.height));
  const src = imgToMat(cv, canvas, Math.round(canvas.width * k), Math.round(canvas.height * k));
  try { return matchFicha(cv, src, tplMat); } finally { src.delete(); }
}
