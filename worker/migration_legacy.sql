-- SOLO para una D1 antigua que todavía NO tenga draws ni claims.people.
-- Ejecutar una sola vez antes de worker/migration.sql.
CREATE TABLE IF NOT EXISTS draws (
  player TEXT PRIMARY KEY, required INTEGER NOT NULL, created_at INTEGER NOT NULL
);
ALTER TABLE claims ADD COLUMN people INTEGER NOT NULL DEFAULT 2;
