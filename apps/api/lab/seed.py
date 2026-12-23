"""Local demo data: `python -m lab.seed`. Goes through the real API so every rule is exercised.

Creates a host (admin), an editor (reviewer) and three makers, then walks the pilot challenges through
results, review and an independent repeat. Safe to run twice: it stops if the host already exists.
The numbers are illustrative fixtures, not physical findings.
"""
import io
import logging
import os
import sys

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

API = "/api/v1"
logger = logging.getLogger("lab.seed")


def photo(label: str, colour: str) -> bytes:
    image = Image.new("RGB", (640, 420), colour)
    draw = ImageDraw.Draw(image)
    draw.rectangle((40, 40, 600, 380), outline="#192321", width=4)
    draw.text((60, 60), f"DEMO EVIDENCE\n{label}", fill="#192321")
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    password = os.environ.get("LDL_SEED_PASSWORD", "")
    if len(password) < 8:
        logger.error("Set LDL_SEED_PASSWORD (8+ characters). See infra/dev.env.example.")
        return 1
    os.environ.setdefault("LDL_ADMIN_EMAIL", "host@lastdroplab.test")
    from . import db
    from .main import app   # imported late so the admin email above is in place

    def join(handle: str) -> TestClient:
        client = TestClient(app)
        r = client.post(API + "/auth/signup", json=dict(email=f"{handle}@lastdroplab.test", handle=handle,
                                                        password=password))
        if r.status_code == 409:
            raise SystemExit("Demo data is already there. Nothing changed.")
        r.raise_for_status()
        client.uid = r.json()["id"]
        with db.engine.begin() as conn:   # demo addresses have no inbox, so they start confirmed
            conn.execute(db.users.update().where(db.users.c.id == client.uid).values(
                verified=True, **(dict(role="admin") if handle == "host" else {})))
        return client

    def ok(response):
        if response.status_code >= 400:
            raise SystemExit(f"Seed step failed: {response.status_code} {response.text}")
        return response.json() if response.content else None

    with TestClient(app):
        host, editor = join("host"), join("editor")
        asha, ravi, mei = join("asha"), join("ravi"), join("mei")
        ok(host.patch(f"{API}/review/users/{editor.uid}", json=dict(role="reviewer")))

        def run(who, cid, pairs, notes, label, **extra):
            asset = ok(who.post(API + "/assets", files={"file": (f"{label}.png", photo(label, "#e1edf6"), "image/png")}))
            rid = ok(who.post(API + "/runs", json=dict(challenge_id=cid, pairs=pairs, notes=notes,
                                                       evidence_ids=[asset["id"]], **extra)))["id"]
            ok(editor.post(f"{API}/review/runs/{rid}", json=dict(action="accept")))
            return rid

        # 1 · The spoon splash: a result, an agreeing repeat (replicated) and a weaker rival design.
        tilt = ok(asha.post(f"{API}/challenges/1/designs", json=dict(
            title="Spoon tilted 18°", description="Same spoon, handle raised so the bowl sheds water sideways.",
            params=dict(tilt_deg=18))))
        first = run(asha, "1", [[12, 7], [10, 8], [11, 6]], "Towels weighed on a 0.1 g kitchen scale. Flow 4 l/min.",
                    "towels after 18 degree run", revision_id=tilt["revision_id"])
        run(ravi, "1", [[12, 8], [11, 7], [10, 6.5]], "Different sink, same spoon size. Matched the flow with a jug.",
            "repeat at 18 degrees", revision_id=tilt["revision_id"], repeat_of=first)
        steep = ok(mei.post(f"{API}/challenges/1/designs", json=dict(
            title="Spoon tilted 35°", description="Steeper again. Water runs down the handle.", approach="ai",
            credits="Angle suggested by a chatbot", parent_id=tilt["id"], params=dict(tilt_deg=35))))
        run(mei, "1", [[11, 9], [12, 10], [10, 9.5]], "Less spray, but my sleeve got wet from the handle.",
            "towels after 35 degree run", revision_id=steep["revision_id"])
        top = ok(asha.post(f"{API}/challenges/1/comments", json=dict(
            body="Hold the flow constant by timing a 1 litre jug before each series. It drifted a lot for me.")))
        ok(ravi.post(f"{API}/challenges/1/comments", json=dict(body="Good call. Mine took 15 s per litre.",
                                                                 parent_id=top["id"])))
        ok(editor.put(f"{API}/comments/{top['id']}/pin"))
        ok(ravi.put(f"{API}/comments/{top['id']}/helpful"))

        # 2 and 39 · first results posted, still waiting for an independent repeat.
        run(ravi, "2", [[9, 4], [8, 5], [10, 4.5]], "Rolled rim versus thin rim, 200 ml over five seconds.",
            "cloth under tumbler rim")
        run(mei, "39", [[14, 6], [13, 7], [15, 6]], "Wider neck with an air channel. Counted glugs on video.",
            "bottle neck comparison")
        # A run waiting at the review desk, so the queue is not empty.
        pending = ok(asha.post(API + "/assets", files={"file": ("visor.png", photo("visor at 40 degrees", "#ffd4b9"),
                                                                "image/png")}))
        ok(asha.post(API + "/runs", json=dict(challenge_id="3", pairs=[[22, 15], [20, 14], [24, 15]],
                                              notes="Visor tilted to 40°, sprayed twice from 30 cm.",
                                              evidence_ids=[pending["id"]])))
        # A member brief in review and one already published.
        brief = ok(mei.post(API + "/challenges", json=dict(
            title="The leaky lunchbox", category="Kitchen", metric="Leak (g)",
            brief="Curry escapes into my bag on the commute. Compare lid seals.",
            method="Fill with 200 ml of water, shake for 10 seconds over a weighed towel.")))
        ok(mei.post(f"{API}/challenges/{brief['id']}/submit"))
        ok(editor.post(f"{API}/review/challenges/{brief['id']}", json=dict(action="publish")))
        waiting = ok(ravi.post(API + "/challenges", json=dict(
            title="Tangled charging cables", category="Home", brief="The drawer of cables is a knot by Friday.")))
        ok(ravi.post(f"{API}/challenges/{waiting['id']}/submit"))

        for voter, picks in ((asha, "1 2 5 18 39"), (ravi, "1 5 17 18 26"), (mei, "1 2 18 26 39"),
                             (host, "1 18"), (editor, "1 5 39")):
            for cid in picks.split():
                ok(voter.put(f"{API}/challenges/{cid}/vote"))
        ok(mei.put(f"{API}/challenges/1/follow"))
    logger.info("Seeded: host (admin), editor (reviewer), asha, ravi, mei. Sign in with <handle>@lastdroplab.test.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
