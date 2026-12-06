import os
import sys
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend"))

import setup_db
setup_db.setup()

from server import Handler


class handler(Handler, BaseHTTPRequestHandler):
    pass
