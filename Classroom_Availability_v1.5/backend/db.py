import hashlib
import hmac
import os
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "database", "campus.db")
if os.environ.get("VERCEL"):
    DB_PATH = "/tmp/campus.db"

PHT = timezone(timedelta(hours=8))


def now_pht():
    return datetime.now(PHT)


def database_url():
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        try:
            with open(os.path.join(BASE_DIR, ".env"), encoding="utf-8") as f:
                for line in f:
                    key, _, val = line.strip().partition("=")
                    if key.strip() == "DATABASE_URL":
                        url = val.strip().strip("\"'")
        except OSError:
            pass
    return url


def using_postgres():
    return bool(database_url())


class PgCursor:

    def __init__(self, cur, lastrowid=None):
        self._cur = cur
        self.lastrowid = lastrowid
        self.rowcount = cur.rowcount

    def fetchone(self):
        return self._cur.fetchone() if self._cur.description else None

    def fetchall(self):
        return self._cur.fetchall() if self._cur.description else []

    def __iter__(self):
        return iter(self.fetchall())


class PgConnection:

    def __init__(self, url):
        import psycopg2
        import psycopg2.extras
        self._raw = psycopg2.connect(url, cursor_factory=psycopg2.extras.RealDictCursor,
                                     connect_timeout=10)
        self._raw.autocommit = True

    def execute(self, sql, params=()):
        text = sql.strip().rstrip(";")
        upper = text.upper()
        cur = self._raw.cursor()
        if upper.startswith("PRAGMA"):
            return PgCursor(cur)
        if upper.startswith("BEGIN"):
            cur.execute("BEGIN")

            cur.execute("SELECT pg_advisory_xact_lock(7001)")
            return PgCursor(cur)
        returning = re.match(r"INSERT\s+INTO\s+(rooms|reservations|users)\b", text, re.I) \
            and "RETURNING" not in upper
        if returning:
            text += " RETURNING id"
        cur.execute(text.replace("?", "%s"), params)
        lastrowid = None
        if returning:
            lastrowid = cur.fetchone()["id"]
        return PgCursor(cur, lastrowid)

    def executescript(self, script):
        self._raw.cursor().execute(script)

    def close(self):
        self._raw.close()


def database_exists():
    if using_postgres():
        conn = get_connection()
        try:
            return conn.execute("SELECT to_regclass('public.users') AS t").fetchone()["t"] is not None
        finally:
            conn.close()
    return os.path.exists(DB_PATH)


def get_connection():
    if using_postgres():
        return PgConnection(database_url())
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.isolation_level = None
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def hash_password(password, salt=None):
    if salt is None:
        salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), 200_000)
    return salt + "$" + digest.hex()


def check_password(password, stored):
    salt = stored.split("$")[0]
    return hmac.compare_digest(hash_password(password, salt), stored)
