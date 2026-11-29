#!/usr/bin/env python3
"""Compatibility launcher: serve the UI and API together using Node.js."""
import os
from pathlib import Path
backend = Path(__file__).resolve().parent.parent / 'backend'
os.chdir(backend)
os.execvp('node', ['node', 'server.js'])
