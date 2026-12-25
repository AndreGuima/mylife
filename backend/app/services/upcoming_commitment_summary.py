"""Próximo compromisso para o Daily Digest.

Mesma regra do painel Próximos Compromissos (frontend/src/utils/
upcomingCommitments.js): despesas recorrentes ativas ainda não lançadas no mês
do vencimento e aportes planejados do Calendário de Aportes. O email mostra só
o primeiro com data de hoje em diante, dentro da janela de dias.
"""

import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from core.formatting import format_brl
from models.expense import Expense
from models.investment_contribution import ContributionStatus, InvestmentContribution
from models.recurring_expense import RecurringExpense
from sqlalchemy.orm import Session, joinedload

WINDOW_DAYS = 30
WEEKDAYS = ["seg.", "ter.", "qua.", "qui.", "sex.", "sáb.", "dom."]


@dataclass(frozen=True)
class Commitment:
    type: str
    date: date
    description: str
    detail: str | None
    value: Decimal


def _month_key(value: date) -> str:
    return f"{value.year:04d}-{value.month:02d}"


def _recurring_due_dates(due_day: int, start: date, end: date) -> list[date]:
    """Vencimentos mensais entre ``start`` e ``end`` (inclusive). Dia 31 em
    meses mais curtos cai no último dia do mês."""
    dates = []
    year, month = start.year, start.month
    while (year, month) <= (end.year, end.month):
        last_day = calendar.monthrange(year, month)[1]
        due = date(year, month, min(due_day, last_day))
        if start <= due <= end:
            dates.append(due)
        month += 1
        if month > 12:
            month, year = 1, year + 1
    return dates


def _launched_months(db: Session, user_id: int, item_ids: list[int]) -> dict[int, set]:
    if not item_ids:
        return {}
    rows = (
        db.query(Expense.recurring_expense_id, Expense.launch_date)
        .filter(
            Expense.user_id == user_id,
            Expense.recurring_expense_id.in_(item_ids),
        )
        .all()
    )
    months: dict[int, set] = {}
    for item_id, launch_date in rows:
        months.setdefault(item_id, set()).add(_month_key(launch_date))
    return months


def find_next_commitment(
    db: Session, user_id: int, today: date, days: int = WINDOW_DAYS
) -> Commitment | None:
    horizon = today + timedelta(days=days)
    candidates: list[Commitment] = []

    recurring = (
        db.query(RecurringExpense)
        .options(joinedload(RecurringExpense.expense_category))
        .filter(
            RecurringExpense.user_id == user_id,
            RecurringExpense.is_active.is_(True),
            RecurringExpense.due_day.isnot(None),
        )
        .all()
    )
    launched = _launched_months(db, user_id, [item.id for item in recurring])
    for item in recurring:
        item_launched = launched.get(item.id, set())
        for due in _recurring_due_dates(item.due_day, today, horizon):
            if item.start_date and due < item.start_date:
                continue
            if _month_key(due) in item_launched:
                continue
            candidates.append(
                Commitment(
                    type="recurring",
                    date=due,
                    description=item.description,
                    detail=(
                        item.expense_category.name if item.expense_category else None
                    ),
                    value=Decimal(item.value or 0),
                )
            )

    contributions = (
        db.query(InvestmentContribution)
        .filter(
            InvestmentContribution.user_id == user_id,
            InvestmentContribution.status == ContributionStatus.planned.value,
            InvestmentContribution.planned_date >= today,
            InvestmentContribution.planned_date <= horizon,
        )
        .all()
    )
    for item in contributions:
        candidates.append(
            Commitment(
                type="contribution",
                date=item.planned_date,
                description=item.description,
                detail="Remanejamento" if item.is_reallocation else None,
                value=Decimal(item.planned_value or 0),
            )
        )

    if not candidates:
        return None
    return min(candidates, key=lambda item: (item.date, item.description))


def _relative_day(days: int) -> str:
    if days == 0:
        return "Hoje"
    if days == 1:
        return "Amanhã"
    return f"Em {days} dias"


def build_next_commitment_email_context(
    db: Session, user_id: int, today: date
) -> dict[str, Any]:
    commitment = find_next_commitment(db, user_id, today)
    if commitment is None:
        return {}

    is_recurring = commitment.type == "recurring"
    return {
        "next_commitment": {
            "date_label": (
                f"{WEEKDAYS[commitment.date.weekday()]}, "
                f"{commitment.date.strftime('%d/%m')}"
            ),
            "relative_label": _relative_day((commitment.date - today).days),
            "description": commitment.description,
            "detail": commitment.detail,
            "type_label": "Despesa Recorrente" if is_recurring else "Aporte",
            "is_recurring": is_recurring,
            "value_label": format_brl(commitment.value),
        }
    }
