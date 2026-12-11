import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers.story import router as story_router
from app.routers.investigation import router as investigation_router
from app.routers.progress import router as progress_router
from app.routers.auth import router as auth_router
from app.routers.login import router as login_router
from app.routers.ai import router as ai_router
from app.routers.ai_play import router as ai_play_router
from app.routers.friends import router as friends_router


app = FastAPI(
    title="Shrek: Who Killed the King?",
    description="Interactive detective story API",
    version="1.0.0"
)


# Deployed frontend address(es), comma separated, e.g.
# CORS_ORIGINS=https://shrek-frontend.onrender.com
extra_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]


# CORS: lets the browser frontend (served from another origin, e.g. the
# `python -m http.server 5500` dev server) call this API. Authentication uses
# the Authorization header (no cookies), so credentials stay off.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "http://127.0.0.1:3000",
        "http://localhost:3000",
        "http://127.0.0.1:8080",
        "http://localhost:8080",
        *extra_origins,
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


app.include_router(story_router)
app.include_router(investigation_router)
app.include_router(progress_router)
app.include_router(auth_router)
app.include_router(login_router)
app.include_router(ai_router)
app.include_router(ai_play_router)
app.include_router(friends_router)


@app.get("/")
def home():
    return {"message": "Shrek Detective API is running"}