"""add recurring_expense_id to expenses

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-10 00:00:01.000000
"""

from typing import Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, None] = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "expenses",
        sa.Column("recurring_expense_id", sa.Integer(), nullable=True),
    )
    op.create_index(
        "ix_expenses_recurring_expense_id",
        "expenses",
        ["recurring_expense_id"],
    )
    op.create_foreign_key(
        "fk_expenses_recurring_expense_id",
        "expenses",
        "recurring_expenses",
        ["recurring_expense_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_expenses_recurring_expense_id",
        "expenses",
        type_="foreignkey",
    )
    op.drop_index("ix_expenses_recurring_expense_id", table_name="expenses")
    op.drop_column("expenses", "recurring_expense_id")
