import { doc, getDoc } from "./firebase.js";
import { db, UNLOCK_AT } from "./firebase.js";

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const slugify = (name) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);

export function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = () => rej(new Error("No se pudo cargar " + src));
    document.head.appendChild(s);
  });
}

// ---------- imágenes (guardadas como dataURL en Firestore) ----------
const imgCache = new Map();
export async function getImage(id) {
  if (imgCache.has(id)) return imgCache.get(id);
  const snap = await getDoc(doc(db, "images", id));
  const data = snap.exists() ? snap.data().data : null;
  if (data) imgCache.set(id, data);
  return data;
}

// Reduce la foto (respeta orientación EXIF) y la devuelve en canvas + dataURL jpeg
export async function compressImage(file, max = 1000, quality = 0.72) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    bmp = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file);
    });
  }
  const w0 = bmp.width, h0 = bmp.height;
  const k = Math.min(1, max / Math.max(w0, h0));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w0 * k); canvas.height = Math.round(h0 * k);
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return { canvas, dataUrl: canvas.toDataURL("image/jpeg", quality) };
}

// ---------- ZIP ----------
export async function downloadZip(items, btn) {
  const old = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = "Preparando ZIP…"; }
  try {
    if (!window.JSZip) await loadScript("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js");
    const zip = new window.JSZip();
    const counts = {};
    for (const it of items) {
      const data = it.data || (await getImage(it.id));
      if (!data) continue;
      const base = (it.playerName || "foto").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "_");
      counts[base] = (counts[base] || 0) + 1;
      zip.file(`${base}_${counts[base]}.jpg`, data.split(",")[1], { base64: true });
    }
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "navidad-fotos.zip";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old; }
  }
}

// ---------- cuenta atrás de descarga ----------
export const isUnlocked = () => Date.now() >= UNLOCK_AT.getTime();
export function countdownText() {
  let s = Math.max(0, Math.floor((UNLOCK_AT.getTime() - Date.now()) / 1000));
  const d = Math.floor(s / 86400); s %= 86400;
  const h = String(Math.floor(s / 3600)).padStart(2, "0"); s %= 3600;
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const sec = String(s % 60).padStart(2, "0");
  return `${d ? d + "d " : ""}${h}:${m}:${sec}`;
}

// ---------- nieve ----------
export function startSnow() {
  const c = document.getElementById("snow"); if (!c) return;
  const ctx = c.getContext("2d");
  let W, H, flakes = [];
  const resize = () => { W = c.width = innerWidth; H = c.height = innerHeight; };
  resize(); addEventListener("resize", resize);
  for (let i = 0; i < 70; i++) flakes.push({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 1 + Math.random() * 3, v: 0.4 + Math.random() * 1.1, p: Math.random() * 6 });
  (function tick() {
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = "rgba(255,255,255,.85)";
    for (const f of flakes) {
      f.y += f.v; f.p += 0.015; f.x += Math.sin(f.p) * 0.5;
      if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill();
    }
    requestAnimationFrame(tick);
  })();
}

export function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.classList.add("show"), 10);
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 400); }, 3500);
}
