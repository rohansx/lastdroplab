"""sign-in through an identity provider"""
import sqlalchemy as sa
from alembic import op

revision = '0012'
down_revision = '0011'


def upgrade() -> None:
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.add_column(sa.Column('oidc_sub', sa.String(), nullable=True))
        batch_op.create_unique_constraint('uq_users_oidc_sub', ['oidc_sub'])


def downgrade() -> None:
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.drop_constraint('uq_users_oidc_sub', type_='unique')
        batch_op.drop_column('oidc_sub')
