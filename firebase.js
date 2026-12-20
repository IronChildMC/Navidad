// ============================================================
//  CONFIGURACIÓN  (sigue el README.md paso a paso)
// ============================================================
export const firebaseConfig = {
  apiKey: "PEGA_AQUI_TU_API_KEY",
  authDomain: "PEGA_AQUI.firebaseapp.com",
  projectId: "PEGA_AQUI",
  appId: "PEGA_AQUI",
};

// Momento en que se habilita la descarga del ZIP para todos.
// 24 de diciembre a las 24:00 = 25 de diciembre 00:00 (hora de España).
export const UNLOCK_AT = new Date("2026-12-25T00:00:00+01:00");

// ============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

export * from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
export * from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

export const configured = !firebaseConfig.apiKey.startsWith("PEGA");
const app = configured ? initializeApp(firebaseConfig) : null;
export const db = app ? getFirestore(app) : null;
export const auth = app ? getAuth(app) : null;
