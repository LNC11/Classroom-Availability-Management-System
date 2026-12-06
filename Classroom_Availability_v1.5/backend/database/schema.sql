-- Database design for the Campus Portal (SQLite)
-- Tables: users, rooms, reservations, sessions

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- student ID or username
  password_hash TEXT NOT NULL,                         -- salt$hash, never plain text
  full_name     TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('student', 'professor', 'admin'))
);

CREATE TABLE rooms (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL UNIQUE,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  features TEXT NOT NULL DEFAULT ''    -- what the room has / is good for (read by the chatbot)
);

CREATE TABLE reservations (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id      INTEGER NOT NULL REFERENCES rooms(id),
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- NULL for sample reservations
  reserved_by    TEXT NOT NULL,                  -- name shown in the list
  reservation_date TEXT NOT NULL,                  -- YYYY-MM-DD
  start_time   TEXT NOT NULL,                  -- HH:MM
  end_time     TEXT NOT NULL,                  -- HH:MM
  purpose      TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (end_time > start_time)
);

CREATE INDEX idx_reservations_room_date ON reservations (room_id, reservation_date);

-- login sessions (one row per signed-in browser)
CREATE TABLE sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL                  -- unix time
);
