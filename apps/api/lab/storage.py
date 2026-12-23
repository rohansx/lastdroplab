"""Where evidence files live: a private S3-compatible bucket when LDL_S3_BUCKET is set, otherwise local disk."""
import os
from pathlib import Path

from fastapi.responses import FileResponse, Response, StreamingResponse

BUCKET = os.getenv("LDL_S3_BUCKET", "")
LOCAL = Path(os.getenv("LDL_ASSET_DIR", Path(__file__).resolve().parents[1] / "var" / "assets"))
_client = None


def client():
    """Created on first use so boto3 is only needed when a bucket is configured."""
    global _client
    if _client is None:
        import boto3   # optional dependency: pip install boto3
        _client = boto3.client("s3", endpoint_url=os.getenv("LDL_S3_ENDPOINT") or None)
    return _client


def put(key: str, data: bytes, mime: str) -> None:
    if BUCKET:
        client().put_object(Bucket=BUCKET, Key=key, Body=data, ContentType=mime)
    else:
        LOCAL.mkdir(parents=True, exist_ok=True)
        (LOCAL / key).write_bytes(data)


def serve(key: str, mime: str, headers: dict[str, str]) -> Response | None:
    """A response for one stored file, or None if it is missing. Access is decided by the caller, never here."""
    if not BUCKET:
        path = LOCAL / key
        return FileResponse(path, media_type=mime, headers=headers) if path.is_file() else None
    try:
        found = client().get_object(Bucket=BUCKET, Key=key)
    except Exception as problem:   # botocore raises its own ClientError; a missing key is the only expected one
        if getattr(problem, "response", {}).get("Error", {}).get("Code") in ("NoSuchKey", "404"):
            return None
        raise
    return StreamingResponse(found["Body"].iter_chunks(), media_type=mime, headers=headers)
