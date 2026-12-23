import logging
import os
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from . import auth, challenges, discussion, experiments, profiles, review
from .db import bootstrap

logger = logging.getLogger("lab")
ORIGINS = set(os.getenv("LDL_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","))


@asynccontextmanager
async def lifespan(app: FastAPI):
    bootstrap()
    yield


app = FastAPI(title="Last Drop Lab", lifespan=lifespan)
for module in (auth, challenges, discussion, experiments, review, profiles):
    app.include_router(module.router)


@app.middleware("http")
async def guard(request: Request, call_next):
    """CSRF: a browser always sends Origin on state-changing requests, so reject any origin we do not serve."""
    origin = request.headers.get("origin")
    if request.method not in ("GET", "HEAD", "OPTIONS") and origin:
        same_host = urlsplit(origin).netloc == request.headers.get("host")
        if not same_host and origin not in ORIGINS:
            return JSONResponse({"detail": "Cross-site request blocked."}, status_code=403)
    response = await call_next(request)
    response.headers.setdefault("Cache-Control", "private, no-store")
    return response


@app.exception_handler(Exception)
async def unexpected(request: Request, error: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse({"detail": "Something went wrong on our side. Please retry."}, status_code=500)


@app.get("/api/v1/health")
def health() -> dict[str, bool]:
    return {"ok": True}
