from __future__ import annotations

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


class RecurringExpense(Base):
    """Despesa fixa mensal sem data de término (ex.: condomínio).

    Não gera lançamentos nem movimenta saldo: é uma projeção usada nos
    indicadores, como o custo médio de vida.
    """

    __tablename__ = "recurring_expenses"
    __table_args__ = (
        Index("ix_recurring_expenses_user_id", "user_id"),
        Index(
            "ix_recurring_expenses_user_expense_category_id",
            "user_id",
            "expense_category_id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    expense_category_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("expense_categories.id", ondelete="RESTRICT"),
        nullable=False,
    )
    due_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime | None] = mapped_column(
        DateTime, server_default=func.current_timestamp()
    )
    updated_at: Mapped[datetime | None] = mapped_column(
        DateTime,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    user: Mapped["User"] = relationship("User", back_populates="recurring_expenses")
    expense_category: Mapped["ExpenseCategory"] = relationship("ExpenseCategory")


from models.expense_category import ExpenseCategory  # noqa: E402,F401
from models.user import User  # noqa: E402,F401
