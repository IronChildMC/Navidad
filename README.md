# 🎄 El Juego de Navidad

Web estática para GitHub Pages con ranking, subida de fotos (mínimo 2 personas), panel de aprobación y descarga ZIP.

| Ruta | Qué es |
|---|---|
| `usuario.github.io/repo/` | El juego (nombre → ranking → "¡Gané!" → catálogo) |
| `usuario.github.io/repo/fotos/` | Panel del organizador (login) para aprobar/rechazar |

GitHub Pages no tiene servidor, así que los datos compartidos viven en **Firebase Firestore** (gratis, plan Spark, sin tarjeta). Las fotos se reducen a ~1000 px y se guardan dentro de Firestore, así que **no necesitas Firebase Storage**.

## 1. Crear el proyecto Firebase (5 min)

1. Ve a <https://console.firebase.google.com> → **Añadir proyecto** (desactiva Analytics).
2. **Compilación → Firestore Database → Crear base de datos** → modo **producción** → región `eur3` (Europa).
3. **Compilación → Authentication → Comenzar → Email/contraseña → Activar**.
4. En Authentication → **Usuarios → Añadir usuario**: pon TU email y una contraseña. Es tu acceso a `/fotos`.
5. Authentication → **Configuración → Dominios autorizados → Añadir** `TUUSUARIO.github.io`.
6. **Configuración del proyecto (⚙️) → Tus apps → `</>` Web** → registra la app y copia el objeto `firebaseConfig`.
7. Pega esos valores en `firebase.js` (`apiKey`, `authDomain`, `projectId`, `appId`). La apiKey de Firebase web es pública por diseño; la seguridad la dan las reglas.

## 2. Reglas de seguridad

Abre `firestore.rules`, cambia `TU_EMAIL@gmail.com` por tu email de administrador y pega todo el contenido en **Firestore → Reglas → Publicar**.

Qué garantizan:
- Cualquiera puede ver el ranking y enviar fotos (siempre como `pending`).
- Una foto **solo se puede ver si está aprobada** (o eres tú).
- Solo tú puedes aprobar, rechazar o borrar.

## 3. Publicar en GitHub Pages

1. Sube el contenido de esta carpeta a un repo (`index.html`, `firebase.js`, `shared.js`, `styles.css`, `fotos/index.html`).
2. Repo → **Settings → Pages → Deploy from a branch → main / (root)**.
3. A los 1-2 minutos: `https://usuario.github.io/repo/` y `https://usuario.github.io/repo/fotos/`.

## Cómo funciona

- **Puntos** = nº de fotos aprobadas por jugador. El ranking se actualiza en tiempo real.
- **2 personas en la foto**: se detectan caras en el propio móvil (face-api.js, modelo TinyFaceDetector). Si salen menos de 2, no deja enviar. No es infalible (caras de perfil o muy pequeñas pueden fallar), por eso la decisión final es tuya en `/fotos`.
- **Catálogo**: todos ven las fotos aprobadas.
- **ZIP**: el botón se activa solo a partir del **25/12/2026 00:00** (hora España). Cámbialo en `UNLOCK_AT` de `firebase.js`. Tú puedes descargar el ZIP en cualquier momento desde `/fotos` → *Aprobadas*.

## Notas

- Si dos personas escriben el mismo nombre, entran como el mismo jugador (es un juego familiar, no hay contraseñas).
- Límites gratuitos de Firestore (50k lecturas/día, 1 GB): de sobra para una cena familiar.
- Para probar en local no abras el HTML con doble clic (los módulos ES no cargan con `file://`): usa `python3 -m http.server` y entra en `localhost:8000`.
