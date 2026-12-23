"""Alembic environment: the engine and table definitions come from lab.db, so there is one source of truth."""
from alembic import context

from lab.db import engine, metadata

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=metadata, render_as_batch=True)   # batch: SQLite ALTERs
    with context.begin_transaction():
        context.run_migrations()
