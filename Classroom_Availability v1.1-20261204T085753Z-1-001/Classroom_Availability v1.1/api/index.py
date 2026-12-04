import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend"))

import setup_db
setup_db.setup()                       # creates the DB in /tmp on a cold start

from server import Handler as handler  # Vercel looks for a class named "handler"
