"""add investment_type_id to patrimony snapshot accounts

Linhas com investment_type_id representam o valor de mercado de um tipo de
investimento (conta dinâmica) no momento do snapshot.

Revision ID: a8b9c0d1e2f3
Revises: f7a8b9c0d1e2
Create Date: 2026-12-18 12:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a8b9c0d1e2f3"
down_revision: Union[str, None] = "f7a8b9c0d1e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "patrimony_snapshot_accounts",
        sa.Column("investment_type_id", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    # As linhas de investimento perdem o significado sem a coluna; remove-as
    # para que o detalhamento volte a conter só contas bancárias.
    op.execute(
        "DELETE FROM patrimony_snapshot_accounts WHERE investment_type_id IS NOT NULL"
    )
    op.drop_column("patrimony_snapshot_accounts", "investment_type_id")
