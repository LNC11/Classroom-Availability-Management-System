"""Creates database/campus.db with the tables and sample data.

    python setup_db.py           -> create it if it does not exist
    python setup_db.py --reset   -> delete everything and start again
"""
import os
import sys
from datetime import date, timedelta

import db

SCHEMA = os.path.join(db.BASE_DIR, "database", "schema.sql")

USERS = [
    # username,    password,     full name,       role
    ("2024-0001", "student123", "Ana Reyes",     "student"),
    ("2024-0002", "student123", "Mark Santos",   "student"),
    ("prof.cruz", "prof123",    "Prof. Cruz",    "professor"),
    ("admin",     "admin123",   "Administrator", "admin"),
]

ROOMS = [("Room 101", 30), ("Room 102", 25), ("Room 201", 40), ("Computer Lab", 35)]

# room, day offset (0 = today), start, end, booked by, purpose
BOOKINGS = [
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
    for name, capacity in ROOMS:
        conn.execute("INSERT INTO rooms (name, capacity) VALUES (?, ?)", (name, capacity))

    for room, offset, start, end, by, purpose in BOOKINGS:
        day = (date.today() + timedelta(days=offset)).isoformat()
        conn.execute(
            """INSERT INTO bookings (room_id, booked_by, booking_date, start_time, end_time, purpose)
               VALUES ((SELECT id FROM rooms WHERE name = ?), ?, ?, ?, ?, ?)""",
            (room, by, day, start, end, purpose),
        )
    conn.close()
    print("Database created:", db.DB_PATH)


def setup(reset=False):
    if reset and os.path.exists(db.DB_PATH):
        os.remove(db.DB_PATH)
    if not os.path.exists(db.DB_PATH):
        create_database()


if __name__ == "__main__":
    setup(reset="--reset" in sys.argv)
