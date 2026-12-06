-- Database design for the Campus Portal (Supabase / PostgreSQL)
-- Same tables as schema.sql. setup_db.py runs this for you the first time the app starts,
-- or paste it into Supabase > SQL Editor and press Run.

CREATE TABLE IF NOT EXISTS users (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      TEXT NOT NULL,                          -- student ID or username
  password_hash TEXT NOT NULL,                          -- salt$hash, never plain text
  full_name     TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('student', 'professor', 'admin'))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_ci ON users (lower(username));   -- not case sensitive

CREATE TABLE IF NOT EXISTS rooms (
  id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name     TEXT NOT NULL UNIQUE,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  features TEXT NOT NULL DEFAULT ''                     -- read by the chatbot
);

CREATE TABLE IF NOT EXISTS reservations (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id      BIGINT NOT NULL REFERENCES rooms(id),
  user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reserved_by    TEXT NOT NULL,
  reservation_date TEXT NOT NULL,                           -- YYYY-MM-DD
  start_time   TEXT NOT NULL,                           -- HH:MM
  end_time     TEXT NOT NULL,                           -- HH:MM
  purpose      TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS idx_reservations_room_date ON reservations (room_id, reservation_date);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);

-- The app talks to the database from the server with the database password, so block
-- direct access through Supabase's public API (anon key).
ALTER TABLE users    ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms    ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
