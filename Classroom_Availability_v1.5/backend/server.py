"""Web server for the Campus Portal.
Serves the files in /frontend and a small JSON API that uses SQLite (or Supabase/PostgreSQL when DATABASE_URL is set).

    python server.py        (from /backend) then open http://localhost:8000
"""
import base64
import hashlib
import hmac
import json
import re
import secrets
import threading
import time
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
USERNAME_RE = re.compile(r"^[A-Za-z0-9._-]{3,30}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


# ---------- login tokens ----------
# A token is signed with a secret key, so ANY server instance can check it without a
# database. (On Vercel every request can run on a different instance with its own
# temporary database, so tokens stored in the database would be "forgotten".)
_secret_cache = []


def get_secret():
    if _secret_cache:
        return _secret_cache[0]
    secret = os.environ.get("SESSION_SECRET", "").strip()
    if not secret:
        if os.environ.get("VERCEL"):
            raise ApiError(500, "Server not set up: add SESSION_SECRET in the Vercel project settings, then redeploy.")
        # on your own computer a secret is created once and saved next to the database
        path = os.path.join(db.BASE_DIR, "database", ".session_secret")
        try:
            with open(path, encoding="utf-8") as f:
                secret = f.read().strip()
        except OSError:
            secret = ""
        if not secret:
            secret = secrets.token_hex(32)
            with open(path, "w", encoding="utf-8") as f:
                f.write(secret)
    _secret_cache.append(secret)
    return secret


def _sign(text):
    return hmac.new(get_secret().encode("utf-8"), text.encode("utf-8"), hashlib.sha256).hexdigest()


def make_token(user_id):
    payload = "%d.%d" % (user_id, int(time.time()) + SESSION_SECONDS)
    return base64.urlsafe_b64encode(payload.encode()).decode().rstrip("=") + "." + _sign(payload)


def read_token(token):
    """Returns the user id inside a valid, not expired token, otherwise None."""
    try:
        encoded, sig = token.split(".")
        payload = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)).decode()
        if not hmac.compare_digest(sig, _sign(payload)):
            return None
        user_id, expires = payload.split(".")
        return int(user_id) if int(expires) > time.time() else None
    except (ValueError, UnicodeDecodeError):
        return None


class ApiError(Exception):
    def __init__(self, status, message, **extra):
        self.status, self.message, self.extra = status, message, extra


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    # ---------- routing ----------
    def do_GET(self):
        if self.path in ("/", "/login-system.html"):
            self.path = "/index.html"
        if self.path.startswith("/api/"):
            self.run_api("GET")
        else:
            super().do_GET()

    def do_POST(self):
        self.run_api("POST")

    def do_PUT(self):
        self.run_api("PUT")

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
        user_id = read_token(self.get_token())
        row = None
        if user_id is not None:
            row = conn.execute(
                "SELECT id, username, full_name, role FROM users WHERE id = ?", (user_id,)
            ).fetchone()
        if row is None:
            raise ApiError(401, "Please sign in again.")
        return row

    def run_api(self, method):
        url = urlparse(self.path)
        path, query = url.path, parse_qs(url.query)
        # On Vercel the rewrite in vercel.json sends every /api/... request to
        # /api/index.py, so the real route arrives in the "route" query value.
        if "route" in query:
            path = "/api/" + query.pop("route")[0].strip("/")
        conn = db.get_connection()
        try:
            data = self.route(method, path, query, conn)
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
        if method == "POST" and path == "/api/rooms":
            return self.create_room(conn, user)
        room_match = re.match(r"^/api/rooms/(\d+)$", path)
        if method == "PUT" and room_match:
            return self.update_room(conn, user, int(room_match.group(1)))
        if method == "DELETE" and room_match:
            return self.delete_room(conn, user, int(room_match.group(1)))
        if path == "/api/users":                            # admin: accounts
            if method == "GET":
                return self.list_users(conn, user)
            if method == "POST":
                return self.create_user(conn, user)
        user_match = re.match(r"^/api/users/(\d+)$", path)
        if method == "DELETE" and user_match:
            return self.delete_user(conn, user, int(user_match.group(1)))
        if method == "GET" and path == "/api/reservations":
            return self.list_reservations(conn, user, query)
        if method == "POST" and path == "/api/reservations":
            return self.create_reservation(conn, user)
        match = re.match(r"^/api/reservations/(\d+)$", path)
        if method == "PUT" and match:
            return self.update_reservation(conn, user, int(match.group(1)))
        if method == "DELETE" and match:
            return self.cancel_reservation(conn, user, int(match.group(1)))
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
            "SELECT id, password_hash, full_name, role FROM users WHERE lower(username) = lower(?)", (username,)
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
        token = make_token(row["id"])
        return {"token": token, "name": row["full_name"], "role": row["role"]}

    # ---------- accounts (admin only) ----------
    def need_admin(self, user):
        if user["role"] != "admin":
            raise ApiError(403, "Only the admin can manage accounts.")

    def list_users(self, conn, user):
        self.need_admin(user)
        rows = conn.execute(
            "SELECT id, username, full_name, role FROM users ORDER BY role, lower(full_name)"
        ).fetchall()
        return [dict(r) for r in rows]

    def create_user(self, conn, user):
        self.need_admin(user)
        body = self.read_json()
        username = str(body.get("username", "")).strip()
        full_name = " ".join(str(body.get("full_name", "")).split())
        password = str(body.get("password", ""))
        role = body.get("role")
        if role not in ("student", "professor"):
            raise ApiError(400, "Role must be student or professor.")
        if not USERNAME_RE.match(username):
            raise ApiError(400, "Username must be 3-30 characters: letters, numbers, dot, dash or underscore.")
        if not full_name or len(full_name) > 60:
            raise ApiError(400, "Please enter the full name (up to 60 characters).")
        if len(password) < 6 or len(password) > 100:
            raise ApiError(400, "Password must be at least 6 characters.")
        conn.execute("BEGIN IMMEDIATE")
        try:
            same = conn.execute("SELECT 1 FROM users WHERE lower(username) = lower(?)", (username,)).fetchone()
            if same:
                conn.execute("ROLLBACK")
                raise ApiError(409, "That username is already taken.")
            cur = conn.execute(
                "INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)",
                (username, db.hash_password(password), full_name, role),
            )
            conn.execute("COMMIT")
        except ApiError:
            raise
        except Exception:
            conn.execute("ROLLBACK")
            raise
        return {"ok": True, "id": cur.lastrowid, "username": username, "full_name": full_name, "role": role}

    def delete_user(self, conn, user, user_id):
        self.need_admin(user)
        row = conn.execute("SELECT role, full_name FROM users WHERE id = ?", (user_id,)).fetchone()
        if row is None:
            raise ApiError(404, "Account not found.")
        if row["role"] == "admin":
            raise ApiError(403, "Admin accounts cannot be removed here.")
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))     # their reservations stay in the list
        return {"ok": True}

    # ---------- chatbot ----------
    def chat(self, conn, user):
        body = self.read_json()
        try:
            return chatbot.reply(conn, user, self.get_token(), body.get("message"))
        except chatbot.ChatError as e:
            raise ApiError(e.status, e.message)

    # ---------- rooms (admin only) ----------
    def read_room_fields(self, conn, user, room_id=None):
        """Checks the room name and capacity. Returns (name, capacity)."""
        if user["role"] != "admin":
            raise ApiError(403, "Only the admin can manage rooms.")
        body = self.read_json()
        name = " ".join(str(body.get("name", "")).split())[:40]
        if not name:
            raise ApiError(400, "Please enter a room name.")
        try:
            capacity = int(body.get("capacity"))
        except (TypeError, ValueError):
            raise ApiError(400, "Capacity must be a whole number.")
        if not 1 <= capacity <= 1000:
            raise ApiError(400, "Capacity must be between 1 and 1000.")
        same = conn.execute(
            "SELECT 1 FROM rooms WHERE lower(name) = lower(?) AND id != ?", (name, room_id or 0)
        ).fetchone()
        if same:
            raise ApiError(409, "A room with that name already exists.")
        return name, capacity

    def create_room(self, conn, user):
        name, capacity = self.read_room_fields(conn, user)
        cur = conn.execute("INSERT INTO rooms (name, capacity) VALUES (?, ?)", (name, capacity))
        return {"ok": True, "id": cur.lastrowid, "name": name}

    def update_room(self, conn, user, room_id):
        name, capacity = self.read_room_fields(conn, user, room_id)
        cur = conn.execute("UPDATE rooms SET name = ?, capacity = ? WHERE id = ?", (name, capacity, room_id))
        if cur.rowcount == 0:
            raise ApiError(404, "Room not found.")
        return {"ok": True, "name": name}

    def delete_room(self, conn, user, room_id):
        if user["role"] != "admin":
            raise ApiError(403, "Only the admin can manage rooms.")
        conn.execute("BEGIN IMMEDIATE")
        try:
            room = conn.execute("SELECT name FROM rooms WHERE id = ?", (room_id,)).fetchone()
            if room is None:
                raise ApiError(404, "Room not found.")
            used = conn.execute("SELECT COUNT(*) AS n FROM reservations WHERE room_id = ?", (room_id,)).fetchone()["n"]
            if used:
                raise ApiError(409, "%s still has %d reservation(s). Remove or move them first." % (room["name"], used))
            conn.execute("DELETE FROM rooms WHERE id = ?", (room_id,))
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
        return {"ok": True}

    # ---------- reservations ----------
    def list_reservations(self, conn, user, query):
        day = (query.get("date") or [""])[0]
        if not DATE_RE.match(day):
            raise ApiError(400, "Please give a date like 2026-11-24.")
        rows = conn.execute(
            """SELECT b.id, r.name AS room, b.reservation_date AS date, b.start_time AS start,
                      b.end_time AS "end", b.reserved_by AS name, b.purpose, b.user_id,
                      b.room_id AS room_id
               FROM reservations b JOIN rooms r ON r.id = b.room_id
               WHERE b.reservation_date = ? ORDER BY b.start_time""",
            (day,),
        ).fetchall()
        result = []
        for r in rows:
            item = dict(r)
            item["mine"] = item.pop("user_id") == user["id"]
            result.append(item)
        return result

    def read_reservation_fields(self, body):
        """Checks the room, date and times sent by the browser. Returns (room_id, day, start, end, purpose)."""
        day, start, end = body.get("date"), body.get("start"), body.get("end")
        purpose = str(body.get("purpose", "")).strip()[:60]
        if not (isinstance(day, str) and DATE_RE.match(day)
                and isinstance(start, str) and TIME_RE.match(start)
                and isinstance(end, str) and TIME_RE.match(end)):
            raise ApiError(400, "Please select a valid date, start time and end time.")
        if end <= start:
            raise ApiError(400, "End time must be after the start time.")
        try:
            room_id = int(body.get("room_id"))
        except (TypeError, ValueError):
            raise ApiError(400, "Please choose a room.")
        return room_id, day, start, end, purpose

    def create_reservation(self, conn, user):
        if user["role"] not in ("professor", "admin"):
            raise ApiError(403, "Only professors and admins can reserve rooms.")
        body = self.read_json()
        room_id, day, start, end, purpose = self.read_reservation_fields(body)
        if day < db.now_pht().date().isoformat():
            raise ApiError(400, "You cannot reserve a date that already passed.")

        # an admin can enter a schedule for someone else (e.g. "Prof. Reyes" or "IT Dept.")
        reserved_by, owner_id = user["full_name"], user["id"]
        if user["role"] == "admin":
            name = str(body.get("reserved_by", "")).strip()[:60]
            if name and name != user["full_name"]:
                reserved_by, owner_id = name, None

        conn.execute("BEGIN IMMEDIATE")             # lock so two students cannot reserve at once
        try:
            room = conn.execute("SELECT name FROM rooms WHERE id = ?", (room_id,)).fetchone()
            if room is None:
                raise ApiError(404, "Room not found.")
            clash = conn.execute(
                """SELECT 1 FROM reservations
                   WHERE room_id = ? AND reservation_date = ? AND start_time < ? AND ? < end_time""",
                (room_id, day, end, start),
            ).fetchone()
            if clash:
                raise ApiError(409, "Sorry, that room was just taken for this time.")
            conn.execute(
                """INSERT INTO reservations (room_id, user_id, reserved_by, reservation_date, start_time, end_time, purpose)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (room_id, owner_id, reserved_by, day, start, end, purpose),
            )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
        return {"ok": True, "room": room["name"]}

    def update_reservation(self, conn, user, reservation_id):
        """Admin only: change the room, date, time, name or purpose of a schedule entry."""
        if user["role"] != "admin":
            raise ApiError(403, "Only the admin can edit the schedule.")
        body = self.read_json()
        room_id, day, start, end, purpose = self.read_reservation_fields(body)
        reserved_by = str(body.get("reserved_by", "")).strip()[:60]
        if not reserved_by:
            raise ApiError(400, "Please enter who the room is reserved for.")

        conn.execute("BEGIN IMMEDIATE")
        try:
            old = conn.execute(
                "SELECT reservation_date FROM reservations WHERE id = ?", (reservation_id,)
            ).fetchone()
            if old is None:
                raise ApiError(404, "Reservation not found.")
            # old entries can still be corrected, but nothing can be moved INTO the past
            if day != old["reservation_date"] and day < db.now_pht().date().isoformat():
                raise ApiError(400, "You cannot move a reservation to a date that already passed.")
            room = conn.execute("SELECT name FROM rooms WHERE id = ?", (room_id,)).fetchone()
            if room is None:
                raise ApiError(404, "Room not found.")
            clash = conn.execute(
                """SELECT 1 FROM reservations
                   WHERE room_id = ? AND reservation_date = ? AND start_time < ? AND ? < end_time
                     AND id != ?""",
                (room_id, day, end, start, reservation_id),
            ).fetchone()
            if clash:
                raise ApiError(409, "That room is already reserved at this time.")
            conn.execute(
                """UPDATE reservations SET room_id = ?, reservation_date = ?, start_time = ?, end_time = ?,
                          reserved_by = ?, purpose = ? WHERE id = ?""",
                (room_id, day, start, end, reserved_by, purpose, reservation_id),
            )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
        return {"ok": True, "room": room["name"]}

    def cancel_reservation(self, conn, user, reservation_id):
        row = conn.execute("SELECT user_id FROM reservations WHERE id = ?", (reservation_id,)).fetchone()
        if row is None:
            raise ApiError(404, "Reservation not found.")
        if row["user_id"] != user["id"] and user["role"] != "admin":
            raise ApiError(403, "You can only cancel your own reservations.")
        conn.execute("DELETE FROM reservations WHERE id = ?", (reservation_id,))
        return {"ok": True}


if __name__ == "__main__":
    setup_db.setup()                                 # creates the database the first time
    if not chatbot.is_configured():
        print("Chatbot is OFF: put your key in the .env file (GROQ_API_KEY=...) and restart.")
    else:
        print("Chatbot is ON (model: %s)" % chatbot.setting("GROQ_MODEL", "openai/gpt-oss-120b"))
    print("Campus Portal running at http://localhost:%d  (Ctrl+C to stop)" % PORT)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
