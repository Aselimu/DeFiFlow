"""Vercel entry point. Locally, demo.py starts backend.main directly."""
from fastapi import FastAPI

from backend.main import app as backend

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/", backend)
