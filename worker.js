// API del Juego de Navidad para Cloudflare Workers + D1.
// Variables necesarias en el Worker:
//   DB              -> binding a la base de datos D1
//   ADMIN_PASSWORD  -> secreto con la contraseña del organizador
//   ALLOWED_ORIGIN  -> (opcional) p. ej. https://usuario.github.io  (por defecto, cualquiera)
//   NTFY_TOPIC      -> (opcional) tema secreto de ntfy.sh para avisar al revisor de fotos pendientes
//   ADMIN_URL       -> (opcional) URL de tu /fotos, se abre al tocar la notificación

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

const slugify = (name) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);

async function sha(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function isAdmin(req, env) {
  const given = req.headers.get("x-admin-password");
  if (!given || !env.ADMIN_PASSWORD) return false;
  const [a, b] = await Promise.all([sha(given), sha(env.ADMIN_PASSWORD)]);
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const STATUSES = ["pending", "approved", "rejected"];
const MAX_IMG = 900_000;
// Sorteo de personas que tienen que salir en la foto. Para cambiar las probabilidades
// repite números: [2, 2, 2, 3, 3, 4] = 50% dos, 33% tres, 17% cuatro.
const DRAW_OPTIONS = [2, 3, 4];

// Aviso push al revisor (ntfy.sh). Nunca debe romper el envío de la foto.
function notifyReviewer(env, ctx, playerName, note) {
  if (!env.NTFY_TOPIC) return;
  const headers = { Title: "Foto por revisar", Priority: "high", Tags: "camera,christmas_tree" };
  if (env.ADMIN_URL) headers.Click = env.ADMIN_URL;
  const body = `${playerName} ha subido una foto y no he detectado la ficha.${note ? "\n\"" + note + "\"" : ""}`;
  const send = fetch(`${env.NTFY_SERVER || "https://ntfy.sh"}/${encodeURIComponent(env.NTFY_TOPIC)}`, { method: "POST", headers, body })
    .catch((e) => console.error("ntfy", e));
  ctx?.waitUntil(send);
}



// ---------------- VOTACIONES + POSE EN 3D ----------------
const VOTE_PRESETS = [
  ["pose3d", "🧍", "Pose en 3D", "Imita la pose del personaje usando tu cámara"],
  ["mimica", "🎭", "Mímica", "Adivina palabras con gestos"],
  ["trivia", "🧠", "Trivia", "Preguntas rápidas para todos"],
  ["dibujo", "🎨", "Dibujo", "Dibuja y deja que los demás adivinen"],
  ["adivina", "🔎", "Adivina quién", "Adivina la persona o personaje"]
];
const POSES = ["t_pose", "left_up", "right_up", "both_up", "crossed", "y_pose", "goalpost", "dancer", "hips", "t_up", "star", "flamingo_l", "flamingo_r", "zombie"];
const POSE_LABELS = { t_pose:"Pose en T", left_up:"Brazo izquierdo arriba", right_up:"Brazo derecho arriba", both_up:"Los dos brazos arriba", crossed:"Brazos cruzados", y_pose:"La Y", goalpost:"Portería", dancer:"Bailarín", hips:"Manos en la cadera", t_up:"Una en T y otra arriba", star:"La estrella", flamingo_l:"Flamenco: rodilla izquierda", flamingo_r:"Flamenco: rodilla derecha", zombie:"Zombi" };
let voteSchemaReady = false;
async function voteInit(env) {
  if (voteSchemaReady) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS vote_games (id TEXT PRIMARY KEY, emoji TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', custom INTEGER NOT NULL DEFAULT 0, by_name TEXT NOT NULL DEFAULT '', by_player TEXT NOT NULL DEFAULT '')"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS votes (player TEXT PRIMARY KEY, game_id TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS vote_result (id INTEGER PRIMARY KEY CHECK(id=1), game_id TEXT NOT NULL, tied INTEGER NOT NULL DEFAULT 0, closed_at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS pose_round (id INTEGER PRIMARY KEY CHECK(id=1), round_id TEXT NOT NULL, pose_id TEXT NOT NULL, winner TEXT, winner_name TEXT, started_at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS pose_points (round_id TEXT PRIMARY KEY, player TEXT NOT NULL, player_name TEXT NOT NULL, created_at INTEGER NOT NULL)"),
  ]);
  for (const g of VOTE_PRESETS) await env.DB.prepare("INSERT OR IGNORE INTO vote_games (id,emoji,name,description,custom,by_name,by_player) VALUES (?,?,?,?,0,'','')").bind(...g).run();
  voteSchemaReady = true;
}
async function voteState(env, player) {
  await voteInit(env);
  const [games, count, voted, result] = await Promise.all([
    env.DB.prepare("SELECT g.id,g.emoji,g.name,g.description AS desc,g.custom,g.by_name AS byName,COUNT(v.player) AS votes FROM vote_games g LEFT JOIN votes v ON v.game_id=g.id GROUP BY g.id ORDER BY g.custom,g.name").all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM players").first(),
    env.DB.prepare("SELECT game_id FROM votes WHERE player=?").bind(player || "").first(),
    env.DB.prepare("SELECT game_id AS gameId,tied,closed_at AS closedAt FROM vote_result WHERE id=1").first()
  ]);
  return { games:games.results.map(g=>({...g,custom:!!g.custom,by:g.byName,votes:Number(g.votes)})), total:count.n, voted:(await env.DB.prepare("SELECT COUNT(*) AS n FROM votes").first()).n, myVote:voted?.game_id || null, result:result?{...result,tied:!!result.tied}:null };
}
async function startPoseRound(env) {
  const old = await env.DB.prepare("SELECT round_id FROM pose_round WHERE id=1").first();
  if (old) return;
  const pose = POSES[crypto.getRandomValues(new Uint32Array(1))[0] % POSES.length];
  await env.DB.prepare("INSERT OR IGNORE INTO pose_round (id,round_id,pose_id,winner,winner_name,started_at) VALUES (1,?,?,NULL,NULL,?)").bind(crypto.randomUUID(),pose,Date.now()).run();
}
async function voteRoute(req, env, url) {
  const p=url.pathname,m=req.method; await voteInit(env);
  if (m==="GET" && p==="/api/votes/state") return json(await voteState(env,url.searchParams.get("player")||""));
  if (m==="POST" && p==="/api/votes/vote") {
    const b=await req.json(), player=String(b.player||""), game=String(b.game||"");
    if (!(await env.DB.prepare("SELECT id FROM players WHERE id=?").bind(player).first())) return json({error:"player"},400);
    if (await env.DB.prepare("SELECT id FROM vote_result WHERE id=1").first()) return json({error:"closed"},409);
    if (!(await env.DB.prepare("SELECT id FROM vote_games WHERE id=?").bind(game).first())) return json({error:"game"},400);
    await env.DB.prepare("INSERT INTO votes (player,game_id) VALUES (?,?) ON CONFLICT(player) DO UPDATE SET game_id=excluded.game_id").bind(player,game).run();
    return json(await voteState(env,player));
  }
  if (m==="POST" && p==="/api/votes/games") {
    const b=await req.json(), player=String(b.player||""), name=String(b.name||"").trim().replace(/\s+/g," ").slice(0,40);
    const pl=await env.DB.prepare("SELECT name FROM players WHERE id=?").bind(player).first();
    if(!pl)return json({error:"player"},400); if(name.length<3)return json({error:"short"},400);
    if(await env.DB.prepare("SELECT id FROM vote_result WHERE id=1").first())return json({error:"closed"},409);
    const dupe=await env.DB.prepare("SELECT id FROM vote_games WHERE lower(name)=lower(?)").bind(name).first(); if(dupe)return json({error:"dup"},409);
    const n=await env.DB.prepare("SELECT COUNT(*) AS n FROM vote_games WHERE custom=1 AND by_player=?").bind(player).first(); if(n.n>=2)return json({error:"limit"},409);
    const id="custom-"+crypto.randomUUID(); await env.DB.prepare("INSERT INTO vote_games (id,emoji,name,description,custom,by_name,by_player) VALUES (?,?,?,'Propuesto por un jugador',1,?,?)").bind(id,"✨",name,pl.name,player).run();
    return json(await voteState(env,player));
  }
  if (p==="/api/votes/close" && m==="POST") {
    if(!(await isAdmin(req,env)))return json({error:"auth"},401);
    if(await env.DB.prepare("SELECT id FROM vote_result WHERE id=1").first())return json(await voteState(env,""));
    const rows=await env.DB.prepare("SELECT g.id,COUNT(v.player) AS n FROM vote_games g LEFT JOIN votes v ON v.game_id=g.id GROUP BY g.id").all();
    const max=Math.max(0,...rows.results.map(x=>Number(x.n))); if(!max)return json({error:"novotes"},400);
    const tied=rows.results.filter(x=>Number(x.n)===max), win=tied[crypto.getRandomValues(new Uint32Array(1))[0]%tied.length];
    await env.DB.prepare("INSERT OR IGNORE INTO vote_result (id,game_id,tied,closed_at) VALUES (1,?,?,?)").bind(win.id,tied.length>1?1:0,Date.now()).run();
    const actual=await env.DB.prepare("SELECT game_id FROM vote_result WHERE id=1").first();
    if(actual?.game_id==="pose3d") await startPoseRound(env);
    return json(await voteState(env,""));
  }
  if (p==="/api/votes/reset" && m==="POST") {
    if(!(await isAdmin(req,env)))return json({error:"auth"},401);
    await env.DB.batch([env.DB.prepare("DELETE FROM votes"),env.DB.prepare("DELETE FROM vote_result"),env.DB.prepare("DELETE FROM pose_round")]);
    return json(await voteState(env,""));
  }
  const del=p.match(/^\/api\/votes\/games\/([\w-]+)$/);
  if(del && m==="DELETE") {
    if(!(await isAdmin(req,env)))return json({error:"auth"},401);
    await env.DB.batch([env.DB.prepare("DELETE FROM votes WHERE game_id=?").bind(del[1]),env.DB.prepare("DELETE FROM vote_games WHERE id=? AND custom=1").bind(del[1])]);
    return json(await voteState(env,""));
  }
  return json({error:"no encontrado"},404);
}
async function poseRoute(req,env,url) {
  const p=url.pathname,m=req.method; await voteInit(env);
  if(m==="GET" && p==="/api/pose/state") {
    const result=await env.DB.prepare("SELECT game_id FROM vote_result WHERE id=1").first();
    if(!result || result.game_id!=="pose3d")return json({active:false});
    await startPoseRound(env);
    const r=await env.DB.prepare("SELECT round_id AS roundId,pose_id AS poseId,winner,winner_name AS winnerName,started_at AS startedAt FROM pose_round WHERE id=1").first();
    return json({active:true,...r,poseLabel:POSE_LABELS[r.poseId]});
  }
  if(m==="POST" && p==="/api/pose/claim") {
    const b=await req.json(), player=String(b.player||""), pose=String(b.poseId||""), score=Number(b.score);
    const pl=await env.DB.prepare("SELECT id,name FROM players WHERE id=?").bind(player).first();
    if(!pl)return json({error:"player"},400);
    const result=await env.DB.prepare("SELECT game_id FROM vote_result WHERE id=1").first();
    if(!result || result.game_id!=="pose3d")return json({error:"inactive"},409);
    await startPoseRound(env);
    const round=await env.DB.prepare("SELECT round_id,pose_id,winner,winner_name FROM pose_round WHERE id=1").first();
    if(pose!==round.pose_id || !Number.isFinite(score) || score<0.82)return json({error:"pose"},400);
    if(round.winner && round.winner!==player)return json({error:"taken",winnerName:round.winner_name},409);
    await env.DB.batch([
      env.DB.prepare("UPDATE pose_round SET winner=?,winner_name=? WHERE id=1 AND winner IS NULL").bind(player,pl.name),
      env.DB.prepare("INSERT OR IGNORE INTO pose_points (round_id,player,player_name,created_at) SELECT round_id,?,?,? FROM pose_round WHERE id=1 AND winner=?").bind(player,pl.name,Date.now(),player)
    ]);
    const final=await env.DB.prepare("SELECT winner,winner_name AS winnerName,pose_id AS poseId FROM pose_round WHERE id=1").first();
    return json({ok:final.winner===player,winner:final.winner,winnerName:final.winnerName,poseId:final.poseId});
  }
  return json({error:"no encontrado"},404);
}

async function route(req, env, url, ctx) {
  const p = url.pathname, m = req.method;
  if (p.startsWith("/api/votes/")) return voteRoute(req, env, url);
  if (p.startsWith("/api/pose/")) return poseRoute(req, env, url);

  if (m === "GET" && p === "/api/state") {
    await voteInit(env);
    const [pl, cl, pw] = await Promise.all([
      env.DB.prepare("SELECT id, name FROM players ORDER BY created_at").all(),
      env.DB.prepare("SELECT id, player, player_name AS playerName, note, status, auto, people, created_at AS createdAt FROM claims ORDER BY created_at").all(),
      env.DB.prepare("SELECT player, player_name AS playerName, created_at AS createdAt FROM pose_points ORDER BY created_at").all(),
    ]);
    return json({ players: pl.results, claims: cl.results.map((c) => ({ ...c, auto: !!c.auto })), poseWins: pw.results });
  }

  if (m === "POST" && p === "/api/join") {
    const { name } = await req.json();
    const clean = String(name || "").trim().replace(/\s+/g, " ").slice(0, 24);
    const id = slugify(clean);
    if (!id) return json({ error: "nombre inválido" }, 400);
    await env.DB.prepare("INSERT OR IGNORE INTO players (id, name, created_at) VALUES (?, ?, ?)").bind(id, clean, Date.now()).run();
    const row = await env.DB.prepare("SELECT id, name FROM players WHERE id = ?").bind(id).first();
    return json({ slug: row.id, name: row.name });
  }

  const dr = p.match(/^\/api\/draw\/([\w-]+)$/);
  if (m === "GET" && dr) {
    const row = await env.DB.prepare("SELECT required FROM draws WHERE player = ?").bind(dr[1]).first();
    return json({ required: row ? row.required : null });
  }

  if (m === "POST" && p === "/api/draw") {
    const { player } = await req.json();
    const pl = await env.DB.prepare("SELECT id FROM players WHERE id = ?").bind(String(player || "")).first();
    if (!pl) return json({ error: "jugador desconocido" }, 400);
    const pick = DRAW_OPTIONS[crypto.getRandomValues(new Uint32Array(1))[0] % DRAW_OPTIONS.length];
    // Si ya tiene un sorteo sin usar, se respeta (no se puede repetir hasta enviar la foto)
    await env.DB.prepare("INSERT OR IGNORE INTO draws (player, required, created_at) VALUES (?, ?, ?)").bind(pl.id, pick, Date.now()).run();
    const row = await env.DB.prepare("SELECT required FROM draws WHERE player = ?").bind(pl.id).first();
    return json({ required: row.required });
  }

  if (m === "POST" && p === "/api/claims") {
    const b = await req.json();
    const player = await env.DB.prepare("SELECT id, name FROM players WHERE id = ?").bind(String(b.player || "")).first();
    if (!player) return json({ error: "jugador desconocido" }, 400);
    const draw = await env.DB.prepare("SELECT required FROM draws WHERE player = ?").bind(player.id).first();
    if (!draw) return json({ error: "sortea primero" }, 400);
    const img = String(b.image || ""), fimg = String(b.fichaImage || "");
    for (const x of [img, fimg]) {
      if (!x.startsWith("data:image/jpeg;base64,") || x.length > MAX_IMG) return json({ error: "imagen inválida" }, 400);
    }
    const id = crypto.randomUUID();
    const auto = b.auto === true;  // pon "false" si quieres revisar TODAS las fotos
    await env.DB.batch([
      env.DB.prepare("INSERT INTO claims (id, player, player_name, note, status, auto, people, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, player.id, player.name, String(b.note || "").slice(0, 120), auto ? "approved" : "pending", auto ? 1 : 0, draw.required, Date.now()),
      env.DB.prepare("INSERT INTO images (id, data) VALUES (?, ?)").bind(id, img),
      env.DB.prepare("INSERT INTO images (id, data) VALUES (?, ?)").bind(id + "-f", fimg),
      env.DB.prepare("DELETE FROM draws WHERE player = ?").bind(player.id),
    ]);
    if (!auto) notifyReviewer(env, ctx, player.name, String(b.note || "").slice(0, 120));
    return json({ id, status: auto ? "approved" : "pending" });
  }

  const im = p.match(/^\/api\/image\/([\w-]+)$/);
  if (m === "GET" && im) {
    const imgId = im[1], isFicha = imgId.endsWith("-f"), claimId = isFicha ? imgId.slice(0, -2) : imgId;
    const row = await env.DB.prepare("SELECT i.data, c.status FROM images i JOIN claims c ON c.id = ? WHERE i.id = ?").bind(claimId, imgId).first();
    const admin = await isAdmin(req, env);
    // La foto de la ficha es solo para el organizador; la de las personas, pública cuando está aprobada
    if (!row || (!admin && (isFicha || row.status !== "approved"))) return json({ error: "no encontrada" }, 404);
    return new Response(JSON.stringify({ data: row.data }), {
      headers: { "content-type": "application/json", "cache-control": admin ? "no-store" : "public, max-age=3600" },
    });
  }

  if (p.startsWith("/api/admin/")) {
    if (!(await isAdmin(req, env))) return json({ error: "no autorizado" }, 401);
    if (m === "GET" && p === "/api/admin/ping") return json({ ok: true });
    if (m === "POST" && p === "/api/admin/status") {
      const { id, status } = await req.json();
      if (!STATUSES.includes(status)) return json({ error: "estado inválido" }, 400);
      await env.DB.prepare("UPDATE claims SET status = ? WHERE id = ?").bind(status, String(id)).run();
      return json({ ok: true });
    }
    const del = p.match(/^\/api\/admin\/claims\/([\w-]+)$/);
    if (m === "DELETE" && del) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM claims WHERE id = ?").bind(del[1]),
        env.DB.prepare("DELETE FROM images WHERE id IN (?, ?)").bind(del[1], del[1] + "-f"),
      ]);
      return json({ ok: true });
    }
  }
  return json({ error: "no encontrado" }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const cors = {
      "access-control-allow-origin": env.ALLOWED_ORIGIN || "*",
      "access-control-allow-headers": "content-type, x-admin-password",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      vary: "origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await route(req, env, new URL(req.url), ctx); }
    catch (e) { console.error(e); res = json({ error: "error del servidor" }, 500); }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },
};
