# 🎄 El Juego de Navidad

Web estática para GitHub Pages con ranking, sorteo de personas, subida de 2 fotos por punto (personas + ficha), panel de aprobación y descarga ZIP.

| Ruta | Qué es |
|---|---|
| `usuario.github.io/repo/` | El juego (nombre → ranking → "¡Gané!" → catálogo) |
| `usuario.github.io/repo/fotos/` | Panel del organizador (contraseña) para aprobar/rechazar |

GitHub Pages no guarda datos, así que ranking y fotos viven en **Cloudflare** (Worker + base de datos D1, plan gratis, solo email, sin tarjeta). Todo se configura desde la web de Cloudflare, sin instalar nada.

> Los menús de Cloudflare cambian a menudo. Si algún nombre en español de abajo no aparece, busca el que va en inglés (D1, Console, Bindings, Variables and Secrets).

## 1. Crear la base de datos (D1)

1. Crea cuenta en <https://dash.cloudflare.com/sign-up> (solo email).
2. Menú **Storage & Databases → D1 SQL Database → Create** → nombre `navidad`.
3. Dentro de la base de datos: pestaña **Console**, pega el contenido de `worker/schema.sql` y pulsa **Execute**.

> **¿Ya habías ejecutado una versión anterior de `schema.sql`?** Tienes dos opciones, elige una:
> - **Conservar los datos**: ejecuta en la consola el contenido de `worker/migration.sql` (solo una vez).
> - **Empezar de cero** (lo más fácil si solo tienes datos de prueba): ejecuta `DROP TABLE players; DROP TABLE claims; DROP TABLE images;` y luego pega `worker/schema.sql` entero.
>
> Además tienes que **volver a pegar `worker/worker.js`** en el Worker (Edit code → pegar → Deploy), porque ha cambiado.

## 2. Crear el Worker (el "servidor")

1. **Compute (Workers) → Create → Create Worker** → nombre `navidad-api` → **Deploy**.
2. **Edit code**: borra lo que hay, pega todo `worker/worker.js` y pulsa **Deploy**.
3. Vuelve al Worker → **Settings → Bindings → Add → D1 database**: variable `DB`, elige `navidad` → Deploy.
4. **Settings → Variables and Secrets → Add**:
   - Tipo **Secret**, nombre `ADMIN_PASSWORD`, valor: la contraseña que quieras para `/fotos` (larga, no uses una típica).
   - (Recomendado) Tipo **Text**, nombre `ALLOWED_ORIGIN`, valor `https://TUUSUARIO.github.io` (sin barra ni ruta). Así solo tu web puede usar la API.
5. **Notificaciones al revisor** (recomendado), también en *Variables and Secrets*:
   - Tipo **Text**, nombre `NTFY_TOPIC`, valor: un nombre largo e inventado, p. ej. `navidad-garcia-x7k29qpw` (es lo que hace privado el canal; no lo compartas).
   - (Opcional) Tipo **Text**, nombre `ADMIN_URL`, valor la URL de tu `/fotos`; al tocar el aviso se abrirá el panel.
   - En el móvil de quien revisa: instala la app **ntfy** (Android / iOS), pulsa **+** y suscríbete al mismo nombre de tema. No hace falta cuenta.
6. Copia la URL del Worker (`https://navidad-api.TUUSUARIO.workers.dev`).
7. **Comprueba que funciona**: abre en el navegador esa URL seguida de `/api/state`, es decir `https://navidad-api.TUUSUARIO.workers.dev/api/state`. Debe salir `{"players":[],"claims":[]}`. Si sale un error, revisa que el binding `DB` esté creado y que ejecutaste `schema.sql`.

## 3. Conectar la web

Abre `api.js` y pon esa URL en `API_URL`.

## 4. Publicar en GitHub Pages

1. Sube a un repo: `index.html`, `api.js`, `shared.js`, `ficha.js`, `ficha.png`, `styles.css` y la carpeta `fotos/` (la carpeta `worker/` es opcional).
2. Repo → **Settings → Pages → Deploy from a branch → main / (root)**.
3. A los 1-2 minutos: `https://usuario.github.io/repo/` y `https://usuario.github.io/repo/fotos/`.

## 5. Prueba antes de la fiesta (hazla con tu móvil, no el día 24)

1. **Entrar**: abre `https://usuario.github.io/repo/`, escribe un nombre y mira que salga el ranking.
2. **Sorteo**: pestaña **¡Gané!** → **Sortear**. Debe salir 2, 3 o 4 personas. Recarga la página: debe seguir saliendo el mismo número.
3. **Con ficha**: imprime `ficha.png` (unos 20 cm). Haz una foto con el número de personas que te tocó y súbela (paso 1). Después una foto de cerca de la ficha (paso 2). Debe decir "punto automático" y sumarte 1 punto. La primera vez tarda porque descarga unos 13 MB.
4. **Sin ficha**: repite el proceso, pero en el paso 2 sube una foto de cualquier otra cosa. Debe quedar "pendiente de revisión" y, si configuraste ntfy, **tiene que llegar el aviso** al móvil del revisor.
5. **Panel**: abre `https://usuario.github.io/repo/fotos/`, entra con la contraseña y comprueba que ves las dos fotos de cada envío y cuántas personas tocaban. Aprueba la pendiente y mira que el punto aparece en el ranking.
6. **Después de probar**, borra las fotos de prueba desde `/fotos` (botón 🗑️).

Si no te deja subir la foto, abre la consola del navegador: un error de "CORS" significa que `ALLOWED_ORIGIN` no coincide con tu dirección de GitHub Pages (tiene que ser exactamente `https://TUUSUARIO.github.io`, sin barra final).

## Cómo funciona

- **Puntos** = nº de fotos aprobadas por jugador. El ranking se refresca solo cada 5 s.
- **Aviso al revisor**: cuando alguien sube una foto y no se detecta la ficha (hay que decidir tú), el servidor manda una notificación push con el nombre y el comentario. Si el aviso falla, la foto se sube igual. Las fotos con punto automático no avisan.
- **Sorteo de personas**: al pulsar **¡Gané!** → **Sortear**, el servidor decide cuántas personas tienen que salir en la foto: 2, 3 o 4, con la misma probabilidad (33 % cada una). El resultado se guarda hasta que envías las fotos: recargar la página o cambiar de móvil no permite volver a sortear. Para cambiar las probabilidades, edita `DRAW_OPTIONS` en `worker/worker.js` (por ejemplo `[2, 2, 2, 3, 3, 4]` = 50 % dos, 33 % tres, 17 % cuatro) y vuelve a publicar el Worker.
- **Foto 1, las personas**: se cuentan las caras en el propio móvil (face-api.js). Si salen menos que las que tocaban, no deja continuar. Con 4 personas la detección es menos fiable (caras de perfil, pequeñas o tapadas): conviene que se vean de frente y con buena luz.
- **Foto 2, la ficha +1**: imprime `ficha.png` de unos 20 cm. La foto es de la ficha de cerca, así que se detecta mucho mejor que dentro de una foto de grupo. La web la busca (OpenCV.js, ~13 MB la primera vez). Si la encuentra, **punto automático** (sale con 🤖 en `/fotos`); si no, queda **pendiente** para que la revises.
  - La comprobación la hace el navegador, así que alguien con conocimientos de código podría saltársela. Desde `/fotos` puedes rechazar o borrar cualquier punto.
  - Si prefieres que todas pasen por ti, en `worker/worker.js` cambia `b.auto === true` por `false` en la línea `const auto = ...`.
- **Fotos privadas hasta aprobarse**: el servidor solo entrega la foto de las personas si está aprobada (o si envías la contraseña de administrador). La foto de la ficha solo la ve el organizador y no aparece en el catálogo ni en el ZIP.
- **Catálogo y ZIP**: todos ven las aprobadas. El botón de descargar se activa solo a partir del **25/12/2026 00:00** (hora España); cámbialo en `UNLOCK_AT` de `api.js`. Tú puedes descargar antes desde `/fotos` → *Aprobadas*.

## Notas

- Si dos personas escriben el mismo nombre, entran como el mismo jugador (no hay contraseñas).
- Límites gratuitos de Cloudflare (100.000 peticiones/día en Workers, 5 GB en D1): de sobra para una cena familiar.
- Para probar en local no abras el HTML con doble clic (los módulos ES no cargan con `file://`): usa `python3 -m http.server` en la carpeta y entra en `localhost:8000`. Si pusiste `ALLOWED_ORIGIN`, para esa prueba quítalo temporalmente.
