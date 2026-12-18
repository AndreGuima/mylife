from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from core.formatting import format_brl
from models.bank_account import BankAccount
from models.investment import Investment
from models.patrimony_snapshot import PatrimonySnapshot
from models.patrimony_snapshot_account import PatrimonySnapshotAccount
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

ZERO = Decimal("0.00")
CENTS = Decimal("0.01")


@dataclass(frozen=True)
class InvestmentTypeTotal:
    investment_type_id: int
    name: str
    total_value: Decimal


def _investment_market_value(item: Investment) -> Decimal:
    # Sem cotação sincronizada, usa o preço médio para não zerar o patrimônio
    # (mesma regra da tela de Patrimônio).
    price = item.current_price
    if price is None:
        price = item.average_price
    return Decimal(item.quantity or 0) * Decimal(price or 0)


def get_investment_type_totals(db: Session, user_id: int) -> list[InvestmentTypeTotal]:
    """Valor de mercado da carteira agrupado por tipo de investimento."""
    investments = (
        db.query(Investment)
        .filter(Investment.user_id == user_id)
        .order_by(Investment.investment_type_id.asc(), Investment.id.asc())
        .all()
    )
    totals: dict[int, Decimal] = {}
    names: dict[int, str] = {}
    for item in investments:
        type_id = item.investment_type_id
        totals[type_id] = totals.get(type_id, ZERO) + _investment_market_value(item)
        names[type_id] = item.investment_type.name if item.investment_type else ""

    return [
        InvestmentTypeTotal(
            investment_type_id=type_id,
            name=names[type_id] or "Investimentos",
            total_value=value.quantize(CENTS, rounding=ROUND_HALF_UP),
        )
        for type_id, value in sorted(totals.items())
    ]


def _signature_key(bank_account_id: int | None, investment_type_id: int | None):
    if investment_type_id is not None:
        return ("investment_type", investment_type_id)
    return ("bank_account", bank_account_id or 0)


def capture_patrimony_snapshot(db: Session, user_id: int) -> None:
    accounts = (
        db.query(BankAccount)
        .filter(BankAccount.user_id == user_id)
        .order_by(BankAccount.id.asc())
        .all()
    )
    investment_totals = get_investment_type_totals(db, user_id)

    total = sum(
        ((account.total_value or ZERO) for account in accounts),
        start=ZERO,
    ) + sum((item.total_value for item in investment_totals), start=ZERO)
    current_signature = sorted(
        [
            (_signature_key(account.id, None), account.total_value or ZERO)
            for account in accounts
        ]
        + [
            (_signature_key(None, item.investment_type_id), item.total_value)
            for item in investment_totals
        ]
    )
    last_snapshot = (
        db.query(PatrimonySnapshot)
        .options(selectinload(PatrimonySnapshot.accounts))
        .filter(PatrimonySnapshot.user_id == user_id)
        .order_by(PatrimonySnapshot.id.desc())
        .first()
    )
    if last_snapshot:
        last_signature = sorted(
            (
                _signature_key(row.bank_account_id, row.investment_type_id),
                row.total_value or ZERO,
            )
            for row in last_snapshot.accounts
        )
        if last_snapshot.total_value == total and last_signature == current_signature:
            return

    snapshot = PatrimonySnapshot(
        user_id=user_id,
        total_value=total,
        has_breakdown=True,
    )
    db.add(snapshot)
    db.flush()

    snapshot.accounts.extend(
        [
            PatrimonySnapshotAccount(
                bank_account_id=account.id,
                account_name=account.name,
                total_value=account.total_value or ZERO,
            )
            for account in accounts
        ]
        + [
            PatrimonySnapshotAccount(
                investment_type_id=item.investment_type_id,
                account_name=item.name[:120],
                total_value=item.total_value,
            )
            for item in investment_totals
        ]
    )


def capture_patrimony_snapshots_for_investors(db: Session) -> int:
    """Snapshot para cada usuário com investimentos (após sync de cotações)."""
    user_ids = [
        user_id
        for (user_id,) in db.query(Investment.user_id)
        .distinct()
        .order_by(Investment.user_id.asc())
        .all()
    ]
    for user_id in user_ids:
        capture_patrimony_snapshot(db, user_id)
    return len(user_ids)


def _previous_month_range(now: datetime) -> tuple[datetime, datetime]:
    current_month_start = datetime(now.year, now.month, 1)
    if now.month == 1:
        previous_month_start = datetime(now.year - 1, 12, 1)
    else:
        previous_month_start = datetime(now.year, now.month - 1, 1)
    return previous_month_start, current_month_start


def _previous_semester_range(now: datetime) -> tuple[datetime, datetime]:
    if now.month <= 6:
        return datetime(now.year - 1, 7, 1), datetime(now.year, 1, 1)
    return datetime(now.year, 1, 1), datetime(now.year, 7, 1)


def _same_day_previous_year_end(now: datetime) -> datetime:
    try:
        previous_year_day = now.replace(year=now.year - 1)
    except ValueError:
        previous_year_day = now.replace(year=now.year - 1, day=28)

    return datetime.combine(
        previous_year_day.date() + timedelta(days=1),
        datetime.min.time(),
    )


def _get_latest_snapshot_total(
    db: Session,
    user_id: int,
    *,
    start: datetime | None = None,
    end: datetime,
) -> Decimal | None:
    query = db.query(PatrimonySnapshot).filter(
        PatrimonySnapshot.user_id == user_id,
        PatrimonySnapshot.snapshot_at < end,
    )
    if start is not None:
        query = query.filter(PatrimonySnapshot.snapshot_at >= start)

    snapshot = query.order_by(
        PatrimonySnapshot.snapshot_at.desc(),
        PatrimonySnapshot.id.desc(),
    ).first()
    if not snapshot:
        return None
    return Decimal(snapshot.total_value or ZERO)


def get_current_patrimony_total(db: Session, user_id: int) -> Decimal:
    total = (
        db.query(func.coalesce(func.sum(BankAccount.total_value), ZERO))
        .filter(BankAccount.user_id == user_id)
        .scalar()
    )
    investments_total = sum(
        (item.total_value for item in get_investment_type_totals(db, user_id)),
        start=ZERO,
    )
    return Decimal(total or ZERO) + investments_total


def get_previous_month_patrimony_total(
    db: Session,
    user_id: int,
    now: datetime | None = None,
) -> Decimal | None:
    previous_month_start, current_month_start = _previous_month_range(
        now or datetime.now(),
    )
    return _get_latest_snapshot_total(
        db,
        user_id,
        start=previous_month_start,
        end=current_month_start,
    )


def get_previous_semester_patrimony_total(
    db: Session,
    user_id: int,
    now: datetime | None = None,
) -> Decimal | None:
    previous_semester_start, current_semester_start = _previous_semester_range(
        now or datetime.now(),
    )
    return _get_latest_snapshot_total(
        db,
        user_id,
        start=previous_semester_start,
        end=current_semester_start,
    )


def get_same_day_previous_year_patrimony_total(
    db: Session,
    user_id: int,
    now: datetime | None = None,
) -> Decimal | None:
    return _get_latest_snapshot_total(
        db,
        user_id,
        end=_same_day_previous_year_end(now or datetime.now()),
    )


def _build_comparison_label(
    current_total: Decimal,
    previous_total: Decimal | None,
    comparison_period: str,
    missing_period: str,
) -> str:
    if previous_total is None:
        return f"Ainda não há montante {missing_period} para comparar."

    delta = current_total - previous_total
    if delta > ZERO:
        return f"Você tem {format_brl(delta)} a mais {comparison_period}."
    if delta < ZERO:
        return f"Você tem {format_brl(abs(delta))} a menos {comparison_period}."
    return f"Você está com o mesmo montante {comparison_period}."


def build_patrimony_email_context(
    db: Session,
    user_id: int,
    now: datetime | None = None,
) -> dict[str, str]:
    current_total = get_current_patrimony_total(db, user_id)
    previous_total = get_previous_month_patrimony_total(db, user_id, now)
    previous_semester_total = get_previous_semester_patrimony_total(db, user_id, now)
    previous_year_total = get_same_day_previous_year_patrimony_total(
        db,
        user_id,
        now,
    )

    return {
        "patrimony_total_label": format_brl(current_total),
        "patrimony_comparison_label": _build_comparison_label(
            current_total,
            previous_total,
            "que o mês passado",
            "do mês passado",
        ),
        "patrimony_semester_comparison_label": _build_comparison_label(
            current_total,
            previous_semester_total,
            "em relação ao semestre passado",
            "do semestre passado",
        ),
        "patrimony_year_comparison_label": _build_comparison_label(
            current_total,
            previous_year_total,
            "em relação ao mesmo dia do ano passado",
            "do mesmo dia do ano passado",
        ),
    }
