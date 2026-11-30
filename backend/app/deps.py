"""Shared FastAPI dependencies for database connections and Ed25519 key manager."""

from __future__ import annotations

from functools import lru_cache
import sqlite3
from typing import Generator

from app.config import DB_PATH, KEY_PATH
from app.crypto.signing import Ed25519KeyManager
from app.database.db import get_connection


@lru_cache(maxsize=1)
def get_key_manager() -> Ed25519KeyManager:
    return Ed25519KeyManager(KEY_PATH)


def get_db() -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection(DB_PATH)
    try:
        yield conn
    finally:
        conn.close()
