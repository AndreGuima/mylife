from __future__ import annotations

from datetime import datetime

from database import Base
from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship


class InvestmentType(Base):
    """Tipo de investimento cadastrável pelo usuário (Ação, FII, ETF, ...).

    `code` é um identificador estável (ex.: "stock", "fii") usado por
    dashboards e integrações; `name` é o rótulo exibido e pode ser renomeado.
    """

    __tablename__ = "investment_types"
    __table_args__ = (
        UniqueConstraint("user_id", "code", name="ux_investment_types_user_code"),
        UniqueConstraint("user_id", "name", name="ux_investment_types_user_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime, server_default=func.current_timestamp()
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    user: Mapped["User"] = relationship("User", back_populates="investment_types")
    investments: Mapped[list["Investment"]] = relationship(
        "Investment", back_populates="investment_type"
    )


from models.investment import Investment  # noqa: E402,F401
from models.user import User  # noqa: E402,F401
