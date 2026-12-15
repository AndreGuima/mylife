from __future__ import annotations

import enum
from datetime import date, datetime
from decimal import Decimal

from database import Base
from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql.expression import false as sa_false


class ContributionStatus(str, enum.Enum):
    planned = "planned"
    done = "done"
    skipped = "skipped"


class InvestmentContribution(Base):
    """Compromisso de aporte em investimentos (planejado, realizado ou pulado).

    Serve como calendário: registra o que o usuário se comprometeu a aportar
    e, ao longo do tempo, o histórico do que de fato foi aportado.
    """

    __tablename__ = "investment_contributions"
    __table_args__ = (
        Index(
            "ix_investment_contributions_user_planned_date",
            "user_id",
            "planned_date",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    planned_date: Mapped[date] = mapped_column(Date, nullable=False)
    planned_value: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=ContributionStatus.planned.value
    )
    realized_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    realized_value: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True
    )
    notes: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Remanejamento: dinheiro que já estava investido (ex.: caixinha) mudando
    # de lugar. Não é dinheiro novo, então não conta como aporte nas projeções.
    is_reallocation: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=sa_false()
    )
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime, server_default=func.current_timestamp()
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    user: Mapped["User"] = relationship(
        "User", back_populates="investment_contributions"
    )


from models.user import User  # noqa: E402,F401
