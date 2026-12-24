import logging
import os
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from . import auth, challenges, compute, discussion, experiments, oidc, planner, profiles, review
from .db import bootstrap

logger = logging.getLogger("lab")
ORIGINS = set(os.getenv("LDL_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","))


@asynccontextmanager
async def lifespan(app: FastAPI):
    bootstrap()
    yield


class BodyLimit:
    """Refuse oversized request bodies before anything is buffered: 51 MB for evidence uploads, 1 MB elsewhere."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.inner(scope, receive, send)
        cap = 51 * 2**20 if scope["path"] == "/api/v1/assets" else 2**20
        declared = dict(scope["headers"]).get(b"content-length", b"0")
        if declared.isdigit() and int(declared) > cap:
            return await JSONResponse({"detail": "That request is too large."}, status_code=413)(scope, receive, send)
        seen = 0

        async def counted():
            nonlocal seen
            message = await receive()
            seen += len(message.get("body", b""))
            # A body without a declared length that runs past the cap is treated as a dropped connection.
            return {"type": "http.disconnect"} if seen > cap else message

        await self.inner(scope, counted, send)


app = FastAPI(title="Last Drop Lab", lifespan=lifespan)
for module in (auth, oidc, challenges, discussion, experiments, compute, planner, review, profiles):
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


app.add_middleware(BodyLimit)   # added last, so it runs first


@app.exception_handler(Exception)
async def unexpected(request: Request, error: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse({"detail": "Something went wrong on our side. Please retry."}, status_code=500)


@app.get("/api/v1/health")
def health() -> dict[str, bool]:
    return {"ok": True}
