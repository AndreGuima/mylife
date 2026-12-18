from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from database import Base
from sqlalchemy import DateTime, ForeignKey, Index, Integer, Numeric, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship


class Investment(Base):
    __tablename__ = "investments"
    __table_args__ = (
        Index("ix_investments_user_ticker", "user_id", "ticker"),
        Index("ix_investments_user_investment_type", "user_id", "investment_type_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    investment_type_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("investment_types.id", ondelete="RESTRICT"),
        nullable=False,
    )
    sector: Mapped[str] = mapped_column(String(120), nullable=False, server_default="")
    ticker: Mapped[str] = mapped_column(String(30), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    average_price: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    current_price: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    price_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime, server_default=func.current_timestamp()
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    user: Mapped["User"] = relationship("User", back_populates="investments")
    investment_type: Mapped["InvestmentType"] = relationship(
        "InvestmentType", back_populates="investments", lazy="joined"
    )
    price_history: Mapped[list["InvestmentPriceHistory"]] = relationship(
        "InvestmentPriceHistory",
        back_populates="investment",
        cascade="all, delete-orphan",
        order_by="InvestmentPriceHistory.captured_at.desc()",
    )

    @property
    def asset_type(self) -> str:
        """Código estável do tipo (ex.: "stock", "fii")."""
        return self.investment_type.code if self.investment_type else ""


from models.investment_price_history import InvestmentPriceHistory  # noqa: E402,F401
from models.investment_type import InvestmentType  # noqa: E402,F401
from models.user import User  # noqa: E402,F401
