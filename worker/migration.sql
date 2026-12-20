-- Ejecuta este archivo UNA SOLA VEZ en D1 para añadir votaciones y Pose en 3D
-- sin borrar jugadores, fotos, sorteos ni puntos existentes.
CREATE TABLE IF NOT EXISTS vote_games (id TEXT PRIMARY KEY, emoji TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', custom INTEGER NOT NULL DEFAULT 0, by_name TEXT NOT NULL DEFAULT '', by_player TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS votes (player TEXT PRIMARY KEY, game_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS vote_result (id INTEGER PRIMARY KEY CHECK(id=1), game_id TEXT NOT NULL, tied INTEGER NOT NULL DEFAULT 0, closed_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pose_round (id INTEGER PRIMARY KEY CHECK(id=1), round_id TEXT NOT NULL, pose_id TEXT NOT NULL, winner TEXT, winner_name TEXT, started_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pose_points (round_id TEXT PRIMARY KEY, player TEXT NOT NULL, player_name TEXT NOT NULL, created_at INTEGER NOT NULL);
