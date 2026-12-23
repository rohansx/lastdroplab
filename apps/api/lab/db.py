import json
import os
from pathlib import Path

from sqlalchemy import Column, Float, ForeignKey, Integer, MetaData, String, Table, create_engine, select

engine = create_engine(os.getenv("DATABASE_URL", "sqlite:///lab.db"))
metadata = MetaData()
challenges = Table("challenges", metadata,
    Column("id", String, primary_key=True),
    *(Column(k, String, nullable=False) for k in ("title", "category", "metric", "brief", "method")))
votes = Table("votes", metadata,
    Column("challenge", ForeignKey("challenges.id"), primary_key=True),
    Column("visitor", String, primary_key=True))
entries = Table("entries", metadata,
    Column("id", Integer, primary_key=True),
    Column("challenge", ForeignKey("challenges.id"), index=True, nullable=False),
    Column("kind", String, nullable=False),
    Column("body", String, nullable=False),
    Column("baseline", Float), Column("variant", Float))


def bootstrap():
    metadata.create_all(engine)
    source = Path(__file__).resolve().parents[3] / "catalog" / "challenges.json"
    with engine.begin() as conn:
        existing = set(conn.scalars(select(challenges.c.id)))
        for row in json.loads(source.read_text(encoding="utf8")):
            row["id"] = str(row["id"])
            if row["id"] not in existing:
                conn.execute(challenges.insert().values(**row))
