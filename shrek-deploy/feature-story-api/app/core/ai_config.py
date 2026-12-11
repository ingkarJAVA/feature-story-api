"""Settings for the AI story generator (Google Gemini, FREE tier only).

Add these lines to your .env (see .env.example):

    GEMINI_API_KEY=<key created in Google AI Studio, project WITHOUT billing>
    GEMINI_MODEL=gemini-3.1-flash-lite
    AI_MAX_STORIES_PER_HOUR=5

The values are read when they are needed (not at import time), so the rest of
the API still starts when the key is missing; only /ai/generate-story answers
with a clear "not configured" error.
"""
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# Same .env file that app/database.py and app/core/config.py read.
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")

DEFAULT_MODEL = "gemini-3.1-flash-lite"
DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

# Models that Google lists as NOT available on the free tier. The generator
# refuses to call them so that a typo in .env can never cost money.
_PAID_ONLY_MARKERS = ("-pro", "gemini-4-carbon", "gemini-4-neon", "gemini-4-argon")


@dataclass(frozen=True)
class AISettings:
    api_key: str | None
    model: str
    base_url: str
    max_stories_per_hour: int
    timeout_seconds: float


def get_ai_settings() -> AISettings:
    try:
        per_hour = int(os.getenv("AI_MAX_STORIES_PER_HOUR", "5"))
    except ValueError:
        per_hour = 5
    return AISettings(
        api_key=(os.getenv("GEMINI_API_KEY") or "").strip() or None,
        model=(os.getenv("GEMINI_MODEL") or DEFAULT_MODEL).strip(),
        # Only changed by the automated tests (they point it at a fake server).
        base_url=(os.getenv("GEMINI_API_BASE_URL") or DEFAULT_BASE_URL).rstrip("/"),
        max_stories_per_hour=max(per_hour, 1),
        timeout_seconds=45.0,
    )


def is_paid_only_model(model: str) -> bool:
    name = model.lower()
    return any(marker in name for marker in _PAID_ONLY_MARKERS)
