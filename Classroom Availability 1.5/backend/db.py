"""Database helpers: connection and password hashing."""
import hashlib
import hmac
import os
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "database", "campus.db")
if os.environ.get("VERCEL"):
    DB_PATH = "/tmp/campus.db"          # Vercel only allows writing to /tmp


# Philippine Time (PHT) is UTC+8 all year (no daylight saving). The server may run in
# another time zone (Vercel uses UTC), so every "now" in the app comes from here.
PHT = timezone(timedelta(hours=8))


def now_pht():
    return datetime.now(PHT)


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row            # lets us use row["name"]
    conn.isolation_level = None               # we call BEGIN / COMMIT ourselves
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def hash_password(password, salt=None):
    """Returns 'salt$hash'. A different random salt is used for every user."""
    if salt is None:
        salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), 200_000)
    return salt + "$" + digest.hex()


def check_password(password, stored):
    salt = stored.split("$")[0]
    return hmac.compare_digest(hash_password(password, salt), stored)
