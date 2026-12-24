// ============================================================
//  CONFIGURACIÓN  (sigue el README.md paso a paso)
// ============================================================
// URL de tu Worker de Cloudflare, sin barra final. Ej: https://navidad-api.tuusuario.workers.dev
export const API_URL = "https://navidad-api.jacogalcraft.workers.dev";

// Momento en que se habilita la descarga del ZIP para todos.
// 24 de diciembre a las 24:00 = 25 de diciembre 00:00 (hora de España).
export const UNLOCK_AT = new Date("2026-12-25T02:00:00+01:00");
// ============================================================

export const configured = !API_URL.includes("PEGA_AQUI");

let adminPw = "";
try { adminPw = sessionStorage.getItem("navidad-admin") || ""; } catch {}
export function setAdminPassword(pw) {
  adminPw = pw;
  try { pw ? sessionStorage.setItem("navidad-admin", pw) : sessionStorage.removeItem("navidad-admin"); } catch {}
}
export const hasAdminPassword = () => !!adminPw;

async function call(path, { method = "GET", body } = {}) {
  const headers = {};
  if (body) headers["content-type"] = "application/json";
  if (adminPw) headers["x-admin-password"] = adminPw;
  const res = await fetch(API_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) { const e = new Error("HTTP " + res.status); e.status = res.status; e.body = await res.json().catch(() => null); throw e; }
  return res.json();
}

export const api = {
  state: () => call("/api/state"),
  join: (name) => call("/api/join", { method: "POST", body: { name } }),
  draw: (player) => call("/api/draw/" + player),
  rollDraw: (player) => call("/api/draw", { method: "POST", body: { player } }),
  claim: (player, note, image, fichaImage, auto) => call("/api/claims", { method: "POST", body: { player, note, image, fichaImage, auto } }),
  image: (id) => call("/api/image/" + id).then((r) => r.data),
  adminPing: () => call("/api/admin/ping"),
  setStatus: (id, status) => call("/api/admin/status", { method: "POST", body: { id, status } }),
  remove: (id) => call("/api/admin/claims/" + id, { method: "DELETE" }),
  // votación de juegos
  votes: (player) => call("/api/votes/state?player=" + encodeURIComponent(player || "")),
  vote: (player, game) => call("/api/votes/vote", { method: "POST", body: { player, game } }),
  propose: (player, name) => call("/api/votes/games", { method: "POST", body: { player, name } }),
  closeVotes: () => call("/api/votes/close", { method: "POST", body: {} }),
  resetVotes: () => call("/api/votes/reset", { method: "POST", body: {} }),
  deleteGame: (id) => call("/api/votes/games/" + encodeURIComponent(id), { method: "DELETE" }),
  poseState: () => call("/api/pose/state"),
  poseClaim: (player, poseId, score) => call("/api/pose/claim", { method: "POST", body: { player, poseId, score } }),
};
