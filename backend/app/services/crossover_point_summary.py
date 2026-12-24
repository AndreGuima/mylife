"""Resumo do "Ponto de Virada" para o Daily Digest.

Replica o cálculo da tela Ponto de Virada (frontend/src/utils/crossoverPoint.js)
a partir das entradas que a tela salva em ``user_preferences`` na categoria
``crossover_point``. Sem entradas salvas, o email não mostra a seção.
"""

import math
from decimal import Decimal
from typing import Any

from core.formatting import format_brl
from models.bank_account import BankAccount
from services.patrimony_snapshot_service import get_investment_type_totals
from services.user_preferences_service import get_user_preferences
from sqlalchemy.orm import Session

PREFERENCE_CATEGORY = "crossover_point"


def _to_number(value: Any) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0.0
    return number if math.isfinite(number) else 0.0


def calculate_monthly_contribution(
    present_value: float,
    future_value: float,
    monthly_rate: float,
    months: float,
) -> float:
    """Aporte mensal (fim de período) para ``present_value`` chegar a
    ``future_value`` em ``months`` meses."""
    if months <= 0:
        return max(future_value - present_value, 0.0)

    growth = (1 + monthly_rate) ** months
    remaining = future_value - present_value * growth
    if remaining <= 0:
        return 0.0
    if monthly_rate == 0:
        return remaining / months
    return (remaining * monthly_rate) / (growth - 1)


def calculate_crossover_point(inputs: dict[str, Any]) -> dict[str, float] | None:
    """Progresso, falta e aporte mensal até o ponto de virada.

    Retorna ``None`` quando as entradas são inválidas (mesmas regras da tela).
    """
    current_age = _to_number(inputs.get("currentAge"))
    retirement_age = _to_number(inputs.get("retirementAge"))
    monthly_spending = _to_number(inputs.get("monthlySpending"))
    other_monthly_income = _to_number(inputs.get("otherMonthlyIncome"))
    withdrawal_rate = _to_number(inputs.get("withdrawalRate")) / 100
    real_return = _to_number(inputs.get("realReturn")) / 100
    current_invested = _to_number(inputs.get("currentInvested"))
    withdrawal_tax = _to_number(inputs.get("withdrawalTax")) / 100

    if (
        withdrawal_rate <= 0
        or real_return <= -1
        or retirement_age < current_age
        or withdrawal_tax < 0
        or withdrawal_tax >= 1
    ):
        return None

    annual_spending = max(monthly_spending - other_monthly_income, 0.0) * 12
    gross_annual_withdrawal = annual_spending / (1 - withdrawal_tax)
    required_patrimony = gross_annual_withdrawal / withdrawal_rate
    years_to_retirement = max(retirement_age - current_age, 0.0)
    crossover_point = required_patrimony / (1 + real_return) ** years_to_retirement

    monthly_rate = (1 + real_return) ** (1 / 12) - 1
    return {
        "crossover_point": crossover_point,
        "progress": (
            current_invested / crossover_point if crossover_point > 0 else 1.0
        ),
        "remaining_to_crossover": max(crossover_point - current_invested, 0.0),
        "monthly_contribution": calculate_monthly_contribution(
            current_invested,
            required_patrimony,
            monthly_rate,
            years_to_retirement * 12,
        ),
    }


def _selected_accounts_total(
    db: Session, user_id: int, selected_ids: list[Any]
) -> float:
    """Soma das contas marcadas na tela ("bank-3", "investment-type-2")."""
    selected = {str(item) for item in selected_ids or []}
    if not selected:
        return 0.0

    total = Decimal("0")
    accounts = db.query(BankAccount).filter(BankAccount.user_id == user_id).all()
    for account in accounts:
        if f"bank-{account.id}" in selected:
            total += Decimal(account.total_value or 0)
    for item in get_investment_type_totals(db, user_id):
        if f"investment-type-{item.investment_type_id}" in selected:
            total += item.total_value
    return float(total)


def _format_percent(value: float) -> str:
    return f"{value * 100:.1f}".replace(".", ",") + "%"


def _format_brl_rounded(value: float) -> str:
    # A tela mostra o ponto de virada sem centavos.
    return format_brl(Decimal(round(value))).removesuffix(",00")


def build_crossover_email_context(db: Session, user_id: int) -> dict[str, Any]:
    inputs = get_user_preferences(db, user_id, PREFERENCE_CATEGORY)
    if not inputs:
        return {}

    inputs = dict(inputs)
    if inputs.get("investedSource", "accounts") != "manual":
        inputs["currentInvested"] = _selected_accounts_total(
            db, user_id, inputs.get("selectedAccountIds") or []
        )

    result = calculate_crossover_point(inputs)
    if result is None:
        return {}

    return {
        "crossover": {
            "progress_label": _format_percent(result["progress"]),
            "progress_bar_percent": round(min(max(result["progress"], 0), 1) * 100),
            "remaining_label": _format_brl_rounded(result["remaining_to_crossover"]),
            "monthly_contribution_label": _format_brl_rounded(
                result["monthly_contribution"]
            ),
            "reached": result["remaining_to_crossover"] <= 0,
        }
    }
