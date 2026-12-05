"""Start the Campus Portal:  python run.py"""
import os
import runpy
import sys

backend = os.path.join(os.path.dirname(os.path.abspath(__file__)), "backend")
os.chdir(backend)
sys.path.insert(0, backend)
runpy.run_path(os.path.join(backend, "server.py"), run_name="__main__")
