"""add investment types table and replace investments.asset_type enum with FK

Revision ID: f7a8b9c0d1e2
Revises: e6f7a8b9c0d1
Create Date: 2026-12-18 00:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f7a8b9c0d1e2"
down_revision: Union[str, None] = "e6f7a8b9c0d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

FK_NAME = "fk_investments_investment_type_id"
DEFAULT_TYPES = (("stock", "Ação"), ("fii", "FII"))


def upgrade() -> None:
    op.create_table(
        "investment_types",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=True,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "code", name="ux_investment_types_user_code"),
        sa.UniqueConstraint("user_id", "name", name="ux_investment_types_user_name"),
    )
    op.create_index("ix_investment_types_user_id", "investment_types", ["user_id"])

    # Tipos padrão para todos os usuários existentes.
    for code, name in DEFAULT_TYPES:
        op.execute(
            sa.text(
                "INSERT INTO investment_types (user_id, code, name) "
                "SELECT u.id, :code, :name FROM users u"
            ).bindparams(code=code, name=name)
        )

    op.add_column(
        "investments",
        sa.Column("investment_type_id", sa.Integer(), nullable=True),
    )

    # Vincula cada investimento ao tipo correspondente ao enum antigo.
    op.execute(
        """
        UPDATE investments i
        JOIN investment_types t
          ON t.user_id = i.user_id
         AND t.code = i.asset_type
        SET i.investment_type_id = t.id
        """
    )

    op.alter_column(
        "investments",
        "investment_type_id",
        existing_type=sa.Integer(),
        nullable=False,
    )
    op.create_foreign_key(
        FK_NAME,
        "investments",
        "investment_types",
        ["investment_type_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_investments_user_investment_type",
        "investments",
        ["user_id", "investment_type_id"],
    )

    op.drop_index("ix_investments_user_asset_type", table_name="investments")
    op.drop_column("investments", "asset_type")


def downgrade() -> None:
    op.add_column(
        "investments",
        sa.Column(
            "asset_type",
            sa.Enum("stock", "fii", name="investment_asset_type_enum"),
            nullable=True,
        ),
    )
    # Tipos personalizados não existem no enum antigo: caem em "stock".
    op.execute(
        """
        UPDATE investments i
        JOIN investment_types t ON t.id = i.investment_type_id
        SET i.asset_type = CASE WHEN t.code = 'fii' THEN 'fii' ELSE 'stock' END
        """
    )
    op.alter_column(
        "investments",
        "asset_type",
        existing_type=sa.Enum("stock", "fii", name="investment_asset_type_enum"),
        nullable=False,
    )
    op.create_index(
        "ix_investments_user_asset_type", "investments", ["user_id", "asset_type"]
    )

    op.drop_constraint(FK_NAME, "investments", type_="foreignkey")
    op.drop_index("ix_investments_user_investment_type", table_name="investments")
    op.drop_column("investments", "investment_type_id")

    op.drop_index("ix_investment_types_user_id", table_name="investment_types")
    op.drop_table("investment_types")
