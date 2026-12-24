"""Tables, engine and the idempotent catalogue seed."""
import json
import os
import re
from pathlib import Path
from uuid import uuid4

from sqlalchemy import (JSON, BigInteger, Boolean, Column, DateTime, Float, ForeignKey, Index, Integer, MetaData, String, Table,
                        UniqueConstraint, create_engine, func, select)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

engine = create_engine(os.getenv("DATABASE_URL", "sqlite:///lab.db"))
# Rate-limit bookkeeping gets its own small pool, so a burst of requests that each hold a connection
# can never starve the limiter they are all waiting on.
side_engine = create_engine(engine.url)
TESTING = os.getenv("LDL_TESTING") == "1"   # exactly "1": "0" or "false" must not switch test shortcuts on
metadata = MetaData()

CATEGORIES = ("Kitchen", "Bathroom", "Home", "Outdoors", "Other")
STATUSES = ("draft", "submitted", "open", "testing", "replicated", "archived")
PUBLIC = ("open", "testing", "replicated")
INTERVAL_UNITS = ("db", "°c", "c")  # no meaningful zero, so no percentages


def new_id():
    return uuid4().hex[:12]


def _id():
    return Column("id", String, primary_key=True, default=new_id)


def _at(name="created"):
    return Column(name, DateTime(timezone=True), server_default=func.now(), nullable=False)


def _fk(name, target, **kw):
    return Column(name, ForeignKey(target), **kw)


users = Table("users", metadata, _id(),
    Column("email", String, unique=True, nullable=False),
    Column("handle", String, unique=True, nullable=False),
    Column("pw", String, nullable=False),                          # empty when an identity provider signs them in
    Column("oidc_sub", String, unique=True),                       # issuer|subject at that provider
    Column("role", String, nullable=False, default="member"),      # member | reviewer | admin
    Column("status", String, nullable=False, default="active"),   # active | suspended
    Column("bio", String, nullable=False, default=""),
    Column("verified", Boolean, nullable=False, default=False),   # the email address was confirmed
    Column("email_updates", Boolean, nullable=False, default=True, server_default="1"),   # digest opt-out
    Column("invited_by", String, index=True), _at())             # user id whose shared link brought them in
tokens = Table("tokens", metadata,
    Column("token", String, primary_key=True),                     # sha256 of the emailed value
    _fk("user", "users.id", nullable=False, index=True),
    Column("purpose", String, nullable=False),                     # verify | reset
    Column("expires", DateTime(timezone=True), nullable=False))
hits = Table("hits", metadata, Column("id", Integer, primary_key=True),   # rate-limit window, shared by all processes
    Column("key", String, nullable=False), Column("action", String, nullable=False),
    Column("at", DateTime(timezone=True), nullable=False),
    Index("hits_key_action", "key", "action"))
sessions = Table("sessions", metadata,
    Column("token", String, primary_key=True),                     # sha256 of the cookie value
    _fk("user", "users.id", nullable=False, index=True),
    Column("expires", DateTime(timezone=True), nullable=False))
challenges = Table("challenges", metadata, _id(),
    Column("legacy", Integer, unique=True),                        # set for the seeded catalogue only
    _fk("author", "users.id"),
    Column("title", String, nullable=False), Column("category", String, nullable=False),
    Column("metric", String, nullable=False), Column("brief", String, nullable=False),
    Column("method", String, nullable=False, default=""),
    Column("help_wanted", Boolean, nullable=False, default=False),  # author asked for help defining the metric
    Column("status", String, nullable=False, default="draft", index=True),
    Column("review_note", String, nullable=False, default=""),
    Column("sponsor", String, nullable=False, default="", server_default=""),      # disclosed on the brief; never ranks
    Column("sponsor_url", String, nullable=False, default="", server_default=""),
    Column("scene", JSON(none_as_null=True)),                                         # a validated Sketch Engine scene, or null
    Column("plan", JSON(none_as_null=True)),                       # optional plan fields, see challenges.Plan
    _fk("parent", "challenges.id"),                                # forked from; votes and results are never inherited
    _fk("merged_into", "challenges.id"),                           # a duplicate points here; its own results stay put
    Column("published", DateTime(timezone=True)), _at())
protocols = Table("protocols", metadata, _id(),
    _fk("challenge", "challenges.id", nullable=False, index=True),
    Column("version", Integer, nullable=False),
    Column("metric", String, nullable=False), Column("unit", String, nullable=False, default=""),
    Column("direction", String, nullable=False, default="lower"),  # lower | higher is better
    Column("scale", String, nullable=False, default="ratio"),      # ratio | interval
    Column("method", String, nullable=False, default=""),
    Column("constraints", String, nullable=False, default=""),
    Column("min_pairs", Integer, nullable=False, default=3),
    Column("tolerance", Float),                                    # absolute, in unit; null = 25% of the original gain
    Column("evidence_required", Boolean, nullable=False, default=True),
    Column("statistic", String, nullable=False, default="mean", server_default="mean"),   # mean | median of the pairs
    Column("template", String, nullable=False, default="", server_default=""),            # a key in templates.TEMPLATES
    _at(), UniqueConstraint("challenge", "version"))
designs = Table("designs", metadata, _id(),
    _fk("challenge", "challenges.id", nullable=False, index=True),
    _fk("owner", "users.id", nullable=False),
    _fk("parent", "designs.id"),
    Column("title", String, nullable=False), Column("description", String, nullable=False, default=""),
    Column("approach", String, nullable=False, default="human"),   # human | ai | nature
    Column("credits", String, nullable=False, default=""),
    Column("licence", String, nullable=False, default="", server_default=""), _at())   # "" means the maker has not said
revisions = Table("revisions", metadata, _id(),
    _fk("design", "designs.id", nullable=False, index=True),
    Column("number", Integer, nullable=False),
    Column("params", JSON, nullable=False, default=dict),
    Column("notes", String, nullable=False, default=""), _at(),
    UniqueConstraint("design", "number"))
runs = Table("runs", metadata, _id(),
    _fk("challenge", "challenges.id", nullable=False, index=True),
    _fk("protocol", "protocols.id", nullable=False),
    _fk("revision", "revisions.id"),
    _fk("performer", "users.id", nullable=False),
    _fk("repeat_of", "runs.id"),
    Column("kind", String, nullable=False, default="physical"),    # physical | simulation | illustration
    Column("state", String, nullable=False, default="pending"),    # pending | accepted | rejected | conflict
    Column("review_note", String, nullable=False, default=""),
    Column("notes", String, nullable=False, default=""),
    Column("failed", Integer, nullable=False, default=0, server_default="0"),          # attempts that gave no reading
    Column("conditions", String, nullable=False, default="", server_default=""),       # how it was launched, poured, held
    Column("pairs", JSON, nullable=False),                         # [[baseline, variant], ...] as entered
    Column("params", JSON(none_as_null=True)),                                        # inputs of a server-computed model run; null otherwise
    Column("replay", JSON(none_as_null=True)),                                        # a simulation's motion; see worker.motion
    Column("pairs_n", Integer, nullable=False, default=0),         # len(pairs), so SQL can apply min_pairs
    Column("baseline", Float, nullable=False), Column("variant", Float, nullable=False),
    Column("improvement", Float, nullable=False), Column("percent", Float),
    Column("agrees", Boolean), _at())
assets = Table("assets", metadata, _id(),
    _fk("owner", "users.id", nullable=False),
    _fk("run", "runs.id", index=True),
    Column("mime", String, nullable=False), Column("size", Integer, nullable=False),
    Column("digest", String, nullable=False), Column("name", String, nullable=False, default=""),
    Column("state", String, nullable=False, default="quarantined"),  # quarantined | approved | rejected
    _at())
comments = Table("comments", metadata, _id(),
    _fk("challenge", "challenges.id", nullable=False, index=True),
    _fk("author", "users.id", nullable=False),
    _fk("parent", "comments.id"), _fk("run", "runs.id"),
    Column("body", String, nullable=False),
    Column("state", String, nullable=False, default="visible"),    # visible | hidden | deleted
    Column("pinned", Boolean, nullable=False, default=False),
    Column("edited", Boolean, nullable=False, default=False), _at())


def _pair(name, target, *extra):
    return Table(name, metadata,
        _fk(target.split(".")[0][:-1], target, primary_key=True),
        _fk("user", "users.id", primary_key=True), *extra, _at())


votes = _pair("votes", "challenges.id")
follows = _pair("follows", "challenges.id", Column("muted", Boolean, nullable=False, default=False))
saves = _pair("saves", "challenges.id")
reactions = _pair("reactions", "comments.id")
reports = Table("reports", metadata, _id(),
    _fk("reporter", "users.id", nullable=False),
    Column("kind", String, nullable=False),                        # comment | run | challenge
    Column("target", String, nullable=False),
    Column("reason", String, nullable=False),
    Column("state", String, nullable=False, default="open"),       # open | upheld | dismissed | appealed | final | overturned
    _fk("resolver", "users.id"), Column("resolution", String, nullable=False, default=""),
    _fk("owner", "users.id"),                                      # whose work this report removed; only they can appeal
    Column("appeal", String, nullable=False, default="", server_default=""),
    Column("answer", String, nullable=False, default="", server_default=""), _at())
audit = Table("audit", metadata, Column("id", Integer, primary_key=True),
    _fk("actor", "users.id"), Column("action", String, nullable=False),
    Column("target", String, nullable=False), Column("detail", String, nullable=False, default=""), _at())
inbox = Table("inbox", metadata, Column("id", Integer, primary_key=True),
    _fk("user", "users.id", nullable=False, index=True),
    Column("event", String, nullable=False),                       # dedupe key
    Column("text", String, nullable=False), Column("link", String, nullable=False),
    Column("read", Boolean, nullable=False, default=False),
    Column("mailed", Boolean, nullable=False, default=False, server_default="0"), _at(),   # already in a digest
    UniqueConstraint("user", "event"))
# Money is whole nanodollars: one dollar is 1_000_000_000.
quotes = Table("quotes", metadata, _id(),
    _fk("user", "users.id", nullable=False), _fk("challenge", "challenges.id", nullable=False),
    _fk("protocol", "protocols.id", nullable=False),
    Column("mode", String, nullable=False), Column("params", JSON, nullable=False),
    Column("rates", String, nullable=False), Column("cap", BigInteger, nullable=False),
    Column("expires", DateTime(timezone=True), nullable=False), _at())
# One row is the reservation, the queue entry and the ledger line, so the three can never disagree.
jobs = Table("jobs", metadata, _id(),
    _fk("quote", "quotes.id", nullable=False, unique=True),        # a quote starts one job, however often it is sent
    _fk("user", "users.id", nullable=False), _fk("challenge", "challenges.id", nullable=False),
    _fk("protocol", "protocols.id", nullable=False), _fk("run", "runs.id"),
    Column("mode", String, nullable=False), Column("params", JSON, nullable=False),
    Column("state", String, nullable=False, default="queued", index=True),   # queued | running | uncertain | done | failed | cancelled
    Column("day", String, nullable=False, index=True),             # UTC day the quota belongs to
    Column("cap", BigInteger, nullable=False), Column("settled", BigInteger),   # null while the cap is still held
    Column("counts", Boolean, nullable=False, default=True),       # false when nothing started or the platform failed
    Column("cancel", Boolean, nullable=False, default=False),
    Column("claim", String), Column("heartbeat", DateTime(timezone=True)),
    Column("error", String, nullable=False, default=""), _at())
planner_calls = Table("planner_calls", metadata, _id(),            # the spending record; the question itself is not kept
    _fk("user", "users.id", nullable=False), Column("month", String, nullable=False, index=True),
    Column("model", String, nullable=False, default=""),
    Column("cap", BigInteger, nullable=False), Column("cost", BigInteger), _at())   # null while the cap is still held
events = Table("events", metadata, Column("id", Integer, primary_key=True),
    Column("name", String, nullable=False), Column("challenge", String, nullable=False, default=""),
    Column("visitor", String, nullable=False),                     # hashed; never a raw token or email
    Column("day", String, nullable=False), _at(),
    UniqueConstraint("name", "challenge", "visitor", "day"))        # the server dedupes repeats


def insert_ignore(conn, table, **values):
    """Insert unless the unique key already exists. Returns True when a row was added."""
    insert = pg_insert if engine.dialect.name == "postgresql" else sqlite_insert
    return conn.execute(insert(table).values(**values).on_conflict_do_nothing()).rowcount > 0


def protocol_defaults(metric, method=""):
    """Derive unit and scale from a metric label such as 'Noise (dB)'."""
    found = re.search(r"\(([^)]+)\)\s*$", metric)
    unit = found.group(1) if found else ""
    scale = "interval" if unit.lower() in INTERVAL_UNITS else "ratio"
    return dict(metric=metric, unit=unit, scale=scale, method=method)


def migrate():
    """Bring the schema to the latest migration. A database made before migrations existed is adopted as the baseline."""
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import inspect

    here = Path(__file__).resolve().parents[1]
    config = Config(str(here / "alembic.ini"))
    config.set_main_option("script_location", str(here / "migrations"))
    names = set(inspect(engine).get_table_names())
    if "users" in names and "alembic_version" not in names:
        raise RuntimeError("This database predates migrations. Start from an empty database, or stamp it by hand "
                           "with `alembic stamp` once its tables match a revision.")
    command.upgrade(config, "head")


def bootstrap():
    migrate()
    source = Path(__file__).resolve().parents[3] / "catalog" / "challenges.json"
    with engine.begin() as conn:
        existing = set(conn.scalars(select(challenges.c.id)))
        for row in json.loads(source.read_text(encoding="utf8")):
            cid = str(row["id"])
            if cid in existing:
                continue
            conn.execute(challenges.insert().values(
                id=cid, legacy=row["id"], status="open", published=func.now(),
                **{k: row[k] for k in ("title", "category", "metric", "brief", "method")}))
            conn.execute(protocols.insert().values(
                challenge=cid, version=1,
                **{**protocol_defaults(row["metric"], row["method"] or row["brief"]), **row.get("protocol", {})}))
        scenes = json.loads(source.with_name("scenes.json").read_text(encoding="utf8"))
        for cid in set(conn.scalars(select(challenges.c.id).where(challenges.c.id.in_(scenes), challenges.c.scene.is_(None)))):
            conn.execute(challenges.update().where(challenges.c.id == cid).values(scene=scenes[cid]))
        # Reviewed changes to seeded challenges. A changed objective is a new protocol version; the old one stays.
        have = {(c, v) for c, v in conn.execute(select(protocols.c.challenge, protocols.c.version))}
        for row in json.loads(source.with_name("revisions.json").read_text(encoding="utf8")):
            cid = str(row["id"])
            if (cid, row["version"]) in have or (cid, row["version"] - 1) not in have:
                continue   # already applied, or a reviewer has since moved this challenge on by hand
            conn.execute(challenges.update().where(challenges.c.id == cid).values(
                **{k: row[k] for k in ("title", "metric", "brief", "method")}))
            conn.execute(protocols.insert().values(
                challenge=cid, version=row["version"],
                **{**protocol_defaults(row["metric"], row["method"]), **row["protocol"]}))
