import os
import sys
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend"))

import setup_db
setup_db.setup()                      # creates the DB in /tmp on a cold start

from server import Handler


# Vercel looks for a class literally named "handler" that extends BaseHTTPRequestHandler.
class handler(Handler, BaseHTTPRequestHandler):
    pass
