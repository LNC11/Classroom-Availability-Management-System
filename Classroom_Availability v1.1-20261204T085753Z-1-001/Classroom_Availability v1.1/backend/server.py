"""Web server for the Campus Portal.
Serves the files in /frontend and a small JSON API that uses the SQLite database.

    python server.py        (from /backend) then open http://localhost:8000
"""
import json
import re
import secrets
import threading
import time
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
import os

import chatbot
import db
import setup_db

PORT = 8000
PUBLIC_DIR = os.path.join(os.path.dirname(db.BASE_DIR), "frontend")
SESSION_SECONDS = 8 * 60 * 60

MAX_TRIES = 3
LOCK_SECONDS = 30
failed_logins = {}            # username -> {"tries": n, "locked_until": time}
failed_lock = threading.Lock()

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class ApiError(Exception):
    def __init__(self, status, message, **extra):
        self.status, self.message, self.extra = status, message, extra


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    # ---------- routing ----------
    def do_GET(self):
        if self.path == "/":
            self.path = "/login-system.html"
        if self.path.startswith("/api/"):
            self.run_api("GET")
        else:
            super().do_GET()

    def do_POST(self):
        self.run_api("POST")

    def do_DELETE(self):
        self.run_api("DELETE")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ---------- helpers ----------
    def send_json(self, status, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > 10_000:
            raise ApiError(413, "Request too large.")
        try:
            data = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            raise ApiError(400, "Invalid JSON.")
        if not isinstance(data, dict):
            raise ApiError(400, "Invalid JSON.")
        return data

    def get_token(self):
        header = self.headers.get("Authorization", "")
        return header[7:] if header.startswith("Bearer ") else ""

    def get_user(self, conn):
        """Returns the logged in user row, or raises 401."""
        row = conn.execute(
            """SELECT u.id, u.username, u.full_name, u.role FROM sessions s
               JOIN users u ON u.id = s.user_id
               WHERE s.token = ? AND s.expires_at > ?""",
            (self.get_token(), int(time.time())),
        ).fetchone()
        if row is None:
            raise ApiError(401, "Please sign in again.")
        return row

    def run_api(self, method):
        url = urlparse(self.path)
        conn = db.get_connection()
        try:
            data = self.route(method, url.path, parse_qs(url.query), conn)
            self.send_json(200, data)
        except ApiError as e:
            self.send_json(e.status, {"error": e.message, **e.extra})
        except Exception as e:                      # unexpected bug
            print("Server error:", repr(e))
            self.send_json(500, {"error": "Server error."})
        finally:
            conn.close()

    def route(self, method, path, query, conn):
        if method == "POST" and path == "/api/login":
            return self.login(conn)
        if method == "POST" and path == "/api/logout":
            conn.execute("DELETE FROM sessions WHERE token = ?", (self.get_token(),))
            chatbot.forget(self.get_token())
            return {"ok": True}

        user = self.get_user(conn)                  # everything below needs a login

        if method == "GET" and path == "/api/me":
            return {"name": user["full_name"], "role": user["role"]}
        if method == "POST" and path == "/api/chat":
            return self.chat(conn, user)
        if method == "DELETE" and path == "/api/chat":      # "new chat" button
            chatbot.clear_history(self.get_token())
            return {"ok": True}
        if method == "GET" and path == "/api/rooms":
            rows = conn.execute("SELECT id, name, capacity FROM rooms ORDER BY id").fetchall()
            return [dict(r) for r in rows]
        if method == "GET" and path == "/api/bookings":
            return self.list_bookings(conn, user, query)
        if method == "POST" and path == "/api/bookings":
            return self.create_booking(conn, user)
        match = re.match(r"^/api/bookings/(\d+)$", path)
        if method == "DELETE" and match:
            return self.cancel_booking(conn, user, int(match.group(1)))
        raise ApiError(404, "Not found.")

    # ---------- login ----------
    def login(self, conn):
        body = self.read_json()
        username = str(body.get("username", "")).strip()
        password = str(body.get("password", ""))
        if not username or not password:
            raise ApiError(400, "Please enter your username and password.")

        key = username.lower()
        with failed_lock:
            info = failed_logins.setdefault(key, {"tries": 0, "locked_until": 0})
            wait = int(info["locked_until"] - time.time())
        if wait > 0:
            raise ApiError(429, "Too many attempts. Try again in %d seconds." % wait)

        row = conn.execute(
            "SELECT id, password_hash, full_name, role FROM users WHERE username = ?", (username,)
        ).fetchone()
        # still hash when the user does not exist so the timing looks the same
        stored = row["password_hash"] if row else db.hash_password("dummy")
        ok = db.check_password(password, stored) and row is not None

        if not ok:
            with failed_lock:
                info["tries"] += 1
                if info["tries"] >= MAX_TRIES:
                    info["tries"] = 0
                    info["locked_until"] = time.time() + LOCK_SECONDS
                    raise ApiError(429, "Too many attempts. Locked for %d seconds." % LOCK_SECONDS)
                left = MAX_TRIES - info["tries"]
            raise ApiError(401, "Wrong username or password. %d attempt(s) left." % left)

        with failed_lock:
            failed_logins.pop(key, None)
        token = secrets.token_urlsafe(32)
        conn.execute("DELETE FROM sessions WHERE expires_at < ?", (int(time.time()),))
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
            (token, row["id"], int(time.time()) + SESSION_SECONDS),
        )
        return {"token": token, "name": row["full_name"], "role": row["role"]}

    # ---------- chatbot ----------
    def chat(self, conn, user):
        body = self.read_json()
        try:
            return chatbot.reply(conn, user, self.get_token(), body.get("message"))
        except chatbot.ChatError as e:
            raise ApiError(e.status, e.message)

    # ---------- bookings ----------
    def list_bookings(self, conn, user, query):
        day = (query.get("date") or [""])[0]
        if not DATE_RE.match(day):
            raise ApiError(400, "Please give a date like 2026-11-24.")
        rows = conn.execute(
            """SELECT b.id, r.name AS room, b.booking_date AS date, b.start_time AS start,
                      b.end_time AS end, b.booked_by AS name, b.purpose, b.user_id
               FROM bookings b JOIN rooms r ON r.id = b.room_id
               WHERE b.booking_date = ? ORDER BY b.start_time""",
            (day,),
        ).fetchall()
        result = []
        for r in rows:
            item = dict(r)
            item["mine"] = item.pop("user_id") == user["id"]
            result.append(item)
        return result

    def create_booking(self, conn, user):
        if user["role"] not in ("professor", "admin"):
            raise ApiError(403, "Only professors and admins can book rooms.")
        body = self.read_json()
        day, start, end = body.get("date"), body.get("start"), body.get("end")
        purpose = str(body.get("purpose", "")).strip()[:60]

        if not (isinstance(day, str) and DATE_RE.match(day)
                and isinstance(start, str) and TIME_RE.match(start)
                and isinstance(end, str) and TIME_RE.match(end)):
            raise ApiError(400, "Please select a valid date, start time and end time.")
        if end <= start:
            raise ApiError(400, "End time must be after the start time.")
        if day < date.today().isoformat():
            raise ApiError(400, "You cannot book a date that already passed.")
        try:
            room_id = int(body.get("room_id"))
        except (TypeError, ValueError):
            raise ApiError(400, "Please choose a room.")

        conn.execute("BEGIN IMMEDIATE")             # lock so two students cannot book at once
        try:
            room = conn.execute("SELECT name FROM rooms WHERE id = ?", (room_id,)).fetchone()
            if room is None:
                raise ApiError(404, "Room not found.")
            clash = conn.execute(
                """SELECT 1 FROM bookings
                   WHERE room_id = ? AND booking_date = ? AND start_time < ? AND ? < end_time""",
                (room_id, day, end, start),
            ).fetchone()
            if clash:
                raise ApiError(409, "Sorry, that room was just taken for this time.")
            conn.execute(
                """INSERT INTO bookings (room_id, user_id, booked_by, booking_date, start_time, end_time, purpose)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (room_id, user["id"], user["full_name"], day, start, end, purpose),
            )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
        return {"ok": True, "room": room["name"]}

    def cancel_booking(self, conn, user, booking_id):
        row = conn.execute("SELECT user_id FROM bookings WHERE id = ?", (booking_id,)).fetchone()
        if row is None:
            raise ApiError(404, "Booking not found.")
        if row["user_id"] != user["id"] and user["role"] != "admin":
            raise ApiError(403, "You can only cancel your own bookings.")
        conn.execute("DELETE FROM bookings WHERE id = ?", (booking_id,))
        return {"ok": True}


if __name__ == "__main__":
    setup_db.setup()                                 # creates the database the first time
    if not chatbot.is_configured():
        print("Chatbot is OFF: put your key in the .env file (GROQ_API_KEY=...) and restart.")
    else:
        print("Chatbot is ON (model: %s)" % chatbot.setting("GROQ_MODEL", "openai/gpt-oss-120b"))
    print("Campus Portal running at http://localhost:%d  (Ctrl+C to stop)" % PORT)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
