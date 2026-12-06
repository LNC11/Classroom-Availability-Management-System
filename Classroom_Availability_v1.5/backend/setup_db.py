"""Creates database/campus.db with the tables and sample data.

    python setup_db.py           -> create it if it does not exist
    python setup_db.py --reset   -> delete everything and start again
"""
import os
import sys
from datetime import timedelta

import db

SCHEMA = os.path.join(db.BASE_DIR, "database", "schema_pg.sql" if db.using_postgres() else "schema.sql")

USERS = [
    # username,    password,     full name,       role
    ("2024-0001", "student123", "Ana Reyes",     "student"),
    ("2024-0002", "student123", "Mark Santos",   "student"),
    ("prof.cruz", "prof123",    "Prof. Cruz",    "professor"),
    ("admin",     "admin123",   "Administrator", "admin"),
]

# name, capacity, features. EDIT the features text to match your real rooms:
# the chatbot reads it to decide which room fits which activity.
ROOMS = [
    ("Room 101", 30, "Standard classroom with movable chairs and desks (they can be pushed aside "
                     "to make open floor space), whiteboard and projector."),
    ("Room 102", 25, "Small classroom with movable chairs and desks and a whiteboard. Good for "
                     "small groups."),
    ("Room 201", 40, "Large lecture room with a projector and a big open area at the front."),
    ("Computer Lab", 35, "Computer laboratory with fixed computers and workstation tables, and a "
                         "projector. Floor space is taken up by desks and equipment, so it is NOT "
                         "suitable for activities that need open floor space (theatre, dance, "
                         "sports, rehearsals)."),
]

# room, day offset (0 = today), start, end, reserved by, purpose
RESERVATIONS = [
    ("Room 102",     0, "09:00", "11:00", "Prof. Reyes", "Lecture"),
    ("Computer Lab", 0, "13:00", "15:00", "IT Dept.",    "Programming lab"),
    ("Room 101",     0, "10:00", "12:00", "Ms. Cruz",    "Tutorial"),
    ("Room 201",     1, "08:00", "10:00", "Prof. Reyes", "Seminar"),
]


def create_database():
    conn = db.get_connection()
    with open(SCHEMA, encoding="utf-8") as f:
        conn.executescript(f.read())

    for username, password, name, role in USERS:
        conn.execute(
            "INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)",
            (username, db.hash_password(password), name, role),
        )
    for name, capacity, features in ROOMS:
        conn.execute("INSERT INTO rooms (name, capacity, features) VALUES (?, ?, ?)",
                     (name, capacity, features))

    for room, offset, start, end, by, purpose in RESERVATIONS:
        day = (db.now_pht().date() + timedelta(days=offset)).isoformat()
        conn.execute(
            """INSERT INTO reservations (room_id, reserved_by, reservation_date, start_time, end_time, purpose)
               VALUES ((SELECT id FROM rooms WHERE name = ?), ?, ?, ?, ?, ?)""",
            (room, by, day, start, end, purpose),
        )
    conn.close()
    print("Database created:", "Supabase / PostgreSQL" if db.using_postgres() else db.DB_PATH)


def migrate():
    """Upgrades an older campus.db: adds the rooms.features column and fills it in."""
    if db.using_postgres():
        return                                   # schema_pg.sql is already up to date
    conn = db.get_connection()
    cols = [r["name"] for r in conn.execute("PRAGMA table_info(rooms)")]
    if "features" not in cols:
        conn.execute("ALTER TABLE rooms ADD COLUMN features TEXT NOT NULL DEFAULT ''")
    for name, _capacity, features in ROOMS:
        conn.execute("UPDATE rooms SET features = ? WHERE name = ? AND features = ''", (features, name))
    conn.close()


def setup(reset=False):
    if reset:
        if db.using_postgres():
            conn = db.get_connection()
            conn.execute("DROP TABLE IF EXISTS sessions, reservations, rooms, users CASCADE")
            conn.close()
        elif os.path.exists(db.DB_PATH):
            os.remove(db.DB_PATH)
    if not db.database_exists():
        create_database()
    migrate()


if __name__ == "__main__":
    setup(reset="--reset" in sys.argv)
