"""Application configuration for ActionProof backend."""

from pathlib import Path
import os


BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("ACTIONPROOF_DATA_DIR", str(BASE_DIR / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = Path(os.getenv("ACTIONPROOF_DB_PATH", str(DATA_DIR / "actionproof.db")))
KEY_PATH = Path(os.getenv("ACTIONPROOF_KEY_PATH", str(DATA_DIR / "ed25519_private_key.pem")))

# Authorized demo human reviewers (never production credentials)
AUTHORIZED_REVIEWERS = {
    "elena.vance@actionproof.demo": {
        "name": "Elena Vance",
        "role": "VP of Finance",
        "max_approval_usd": 250000.0,
    },
    "marcus.chen@actionproof.demo": {
        "name": "Marcus Chen",
        "role": "Chief Information Security Officer",
        "max_approval_usd": 500000.0,
    },
    "priya.nair@actionproof.demo": {
        "name": "Priya Nair",
        "role": "Controller",
        "max_approval_usd": 100000.0,
    },
}
