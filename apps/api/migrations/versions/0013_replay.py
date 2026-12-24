"""keep a simulation's motion"""
import sqlalchemy as sa
from alembic import op

revision = '0013'
down_revision = '0012'


def upgrade() -> None:
    op.add_column('runs', sa.Column('replay', sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column('runs', 'replay')
