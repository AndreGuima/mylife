"""make bank account objective optional

Revision ID: e6f7a8b9c0d1
Revises: d5e6f7a8b9c0
Create Date: 2026-12-15 00:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e6f7a8b9c0d1"
down_revision: Union[str, None] = "d5e6f7a8b9c0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

FK_NAME = "fk_bank_accounts_objective_dream_id"


def _drop_objective_dream_fk() -> None:
    # O nome da FK varia por banco (ex.: bank_accounts_ibfk_2 no MySQL),
    # então é descoberto pela introspecção em vez de fixo.
    inspector = sa.inspect(op.get_bind())
    for fk in inspector.get_foreign_keys("bank_accounts"):
        if fk.get("constrained_columns") == ["objective_dream_id"] and fk.get("name"):
            op.drop_constraint(fk["name"], "bank_accounts", type_="foreignkey")


def upgrade() -> None:
    _drop_objective_dream_fk()
    op.alter_column(
        "bank_accounts",
        "objective_dream_id",
        existing_type=sa.Integer(),
        nullable=True,
    )
    op.create_foreign_key(
        FK_NAME,
        "bank_accounts",
        "dreams",
        ["objective_dream_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    _drop_objective_dream_fk()
    op.alter_column(
        "bank_accounts",
        "objective_dream_id",
        existing_type=sa.Integer(),
        nullable=False,
    )
    op.create_foreign_key(
        FK_NAME,
        "bank_accounts",
        "dreams",
        ["objective_dream_id"],
        ["id"],
        ondelete="RESTRICT",
    )
