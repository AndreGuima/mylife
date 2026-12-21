from datetime import date, timedelta
from decimal import Decimal

from core.dependencies import get_current_user
from database import get_db
from fastapi import APIRouter, Depends, HTTPException, Query, status
from models.credit_card import CreditCard
from models.credit_card_spending_limit import CreditCardSpendingLimit
from models.user import User
from schemas.credit_card import (
    CreditCardCreate,
    CreditCardCycleDashboardRead,
    CreditCardCycleDayPoint,
    CreditCardCycleExpenseRead,
    CreditCardCycleExpensesRead,
    CreditCardInvoiceCycleRead,
    CreditCardRead,
    CreditCardSettingsRead,
    CreditCardSettingsUpdate,
    CreditCardSpendingLimitItem,
    CreditCardUpdate,
)
from services.credit_card_cycle import (
    build_planned_anchors,
    build_timeline,
    compute_cycle,
    planned_value_at,
)
from services.credit_card_cycle_summary import (
    cycle_due_date,
    invoice_cycle_for_month,
    load_cycle_expenses,
    load_daily_totals,
    load_limits,
    open_invoice_cycle,
)
from sqlalchemy.orm import Session

router = APIRouter(prefix="/credit-cards", tags=["Credit Cards"])


def _to_response(card: CreditCard) -> CreditCardRead:
    return CreditCardRead(
        id=card.id,
        name=card.name,
        due_day=card.due_day,
        closing_day=card.closing_day,
        created_at=card.created_at,
        updated_at=card.updated_at,
    )


def _get_user_card_or_404(db: Session, user_id: int, card_id: int) -> CreditCard:
    card = (
        db.query(CreditCard)
        .filter(CreditCard.id == card_id, CreditCard.user_id == user_id)
        .first()
    )
    if not card:
        raise HTTPException(status_code=404, detail="Cartão não encontrado")
    return card


@router.get("", response_model=list[CreditCardRead])
def list_credit_cards(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    cards = (
        db.query(CreditCard)
        .filter(CreditCard.user_id == user.id)
        .order_by(CreditCard.created_at.desc(), CreditCard.id.desc())
        .all()
    )
    return [_to_response(card) for card in cards]


@router.post("", status_code=status.HTTP_201_CREATED, response_model=CreditCardRead)
def create_credit_card(
    payload: CreditCardCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Nome é obrigatório")
    exists = (
        db.query(CreditCard)
        .filter(CreditCard.user_id == user.id, CreditCard.name == clean_name)
        .first()
    )
    if exists:
        raise HTTPException(status_code=400, detail="Cartão já existe")

    card = CreditCard(user_id=user.id, name=clean_name)
    db.add(card)
    db.commit()

    created = _get_user_card_or_404(db, user.id, card.id)
    return _to_response(created)


@router.patch("/{card_id}", response_model=CreditCardRead)
def update_credit_card(
    card_id: int,
    payload: CreditCardUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    card = _get_user_card_or_404(db, user.id, card_id)

    if payload.name is not None:
        clean_name = payload.name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Nome é obrigatório")
        exists = (
            db.query(CreditCard)
            .filter(
                CreditCard.user_id == user.id,
                CreditCard.name == clean_name,
                CreditCard.id != card_id,
            )
            .first()
        )
        if exists:
            raise HTTPException(status_code=400, detail="Cartão já existe")
        card.name = clean_name

    db.commit()

    updated = _get_user_card_or_404(db, user.id, card_id)
    return _to_response(updated)


@router.delete("/{card_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_credit_card(
    card_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    card = _get_user_card_or_404(db, user.id, card_id)
    db.delete(card)
    db.commit()
    return None


def _to_settings_response(
    card: CreditCard, limits: list[CreditCardSpendingLimit]
) -> CreditCardSettingsRead:
    return CreditCardSettingsRead(
        credit_card_id=card.id,
        due_day=card.due_day,
        closing_day=card.closing_day,
        limits=[
            CreditCardSpendingLimitItem(
                day_of_month=item.day_of_month, limit_amount=item.limit_amount
            )
            for item in limits
        ],
    )


@router.get("/{card_id}/settings", response_model=CreditCardSettingsRead)
def get_credit_card_settings(
    card_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    card = _get_user_card_or_404(db, user.id, card_id)
    return _to_settings_response(card, load_limits(db, card.id))


@router.put("/{card_id}/settings", response_model=CreditCardSettingsRead)
def update_credit_card_settings(
    card_id: int,
    payload: CreditCardSettingsUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Replace the card's due day and its full list of spending limits."""
    card = _get_user_card_or_404(db, user.id, card_id)
    card.due_day = payload.due_day
    card.closing_day = payload.closing_day

    db.query(CreditCardSpendingLimit).filter(
        CreditCardSpendingLimit.credit_card_id == card.id
    ).delete(synchronize_session=False)
    # Flush the delete before inserting, so the (card, day) unique key is free.
    db.flush()
    for item in payload.limits:
        db.add(
            CreditCardSpendingLimit(
                credit_card_id=card.id,
                day_of_month=item.day_of_month,
                limit_amount=item.limit_amount,
            )
        )
    db.commit()

    card = _get_user_card_or_404(db, user.id, card_id)
    return _to_settings_response(card, load_limits(db, card.id))


def _resolve_cycle(card: CreditCard, reference: date) -> tuple[date, date]:
    # The cycle ends on the closing day; without it, fall back to the due day.
    boundary_day = card.closing_day or card.due_day
    if boundary_day is None:
        raise HTTPException(
            status_code=400,
            detail="Defina o dia de fechamento do cartão para ver o ciclo",
        )
    return compute_cycle(boundary_day, reference)


@router.get("/{card_id}/open-invoice", response_model=CreditCardInvoiceCycleRead)
def get_credit_card_open_invoice(
    card_id: int,
    reference: date | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Fatura a pagar por padrão: a mais antiga em aberto ou a do ciclo atual.

    ``year``/``month`` são o mês de vencimento (ou de fechamento, sem dia de
    vencimento), no mesmo formato de ``/invoice-cycle``.
    """
    card = _get_user_card_or_404(db, user.id, card_id)
    cycle = open_invoice_cycle(db, user.id, card, reference or date.today())
    if cycle is None:
        raise HTTPException(
            status_code=400,
            detail="Defina o dia de fechamento do cartão para ver o ciclo",
        )
    cycle_start, cycle_end, due_date = cycle
    key = due_date or cycle_end
    return CreditCardInvoiceCycleRead(
        credit_card_id=card.id,
        year=key.year,
        month=key.month,
        cycle_start=cycle_start,
        cycle_end=cycle_end,
        due_date=due_date,
    )


@router.get("/{card_id}/invoice-cycle", response_model=CreditCardInvoiceCycleRead)
def get_credit_card_invoice_cycle(
    card_id: int,
    year: int = Query(ge=2000, le=2100),
    month: int = Query(ge=1, le=12),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Ciclo de compras da fatura que vence no mês informado."""
    card = _get_user_card_or_404(db, user.id, card_id)
    cycle = invoice_cycle_for_month(card, year, month)
    if cycle is None:
        raise HTTPException(
            status_code=400,
            detail="Defina o dia de fechamento do cartão para ver o ciclo",
        )
    cycle_start, cycle_end, due_date = cycle
    return CreditCardInvoiceCycleRead(
        credit_card_id=card.id,
        year=year,
        month=month,
        cycle_start=cycle_start,
        cycle_end=cycle_end,
        due_date=due_date,
    )


@router.get("/{card_id}/cycle-expenses", response_model=CreditCardCycleExpensesRead)
def get_credit_card_cycle_expenses(
    card_id: int,
    reference_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Lançamentos que compõem o "Gasto no ciclo" do cycle-dashboard."""
    card = _get_user_card_or_404(db, user.id, card_id)
    cycle_start, cycle_end = _resolve_cycle(card, reference_date or date.today())
    expenses = load_cycle_expenses(db, user.id, card.id, cycle_start, cycle_end)

    return CreditCardCycleExpensesRead(
        credit_card_id=card.id,
        cycle_start=cycle_start,
        cycle_end=cycle_end,
        total=sum((item.value for item in expenses), start=Decimal("0")),
        items=[
            CreditCardCycleExpenseRead(
                id=item.id,
                launch_date=item.launch_date,
                description=item.description,
                value=item.value,
                expense_category_id=item.expense_category_id,
                expense_category_name=(
                    item.expense_category.name if item.expense_category else ""
                ),
                recurring_expense_id=item.recurring_expense_id,
                invoice_paid_at=item.invoice_paid_at,
            )
            for item in expenses
        ],
    )


@router.get("/{card_id}/cycle-dashboard", response_model=CreditCardCycleDashboardRead)
def get_credit_card_cycle_dashboard(
    card_id: int,
    reference_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    card = _get_user_card_or_404(db, user.id, card_id)
    reference = reference_date or date.today()
    cycle_start, cycle_end = _resolve_cycle(card, reference)
    due_date = cycle_due_date(card, cycle_end)
    daily_totals = load_daily_totals(db, user.id, card.id, cycle_start, cycle_end)

    anchors = build_planned_anchors(
        ((item.day_of_month, item.limit_amount) for item in load_limits(db, card.id)),
        cycle_start,
        cycle_end,
    )
    timeline = build_timeline(cycle_start, cycle_end, daily_totals, anchors)

    clamped_reference = min(max(reference, cycle_start), cycle_end)
    return CreditCardCycleDashboardRead(
        credit_card_id=card.id,
        due_day=card.due_day,
        closing_day=card.closing_day,
        cycle_start=cycle_start,
        cycle_end=cycle_end,
        due_date=due_date,
        previous_reference_date=cycle_start - timedelta(days=1),
        next_reference_date=cycle_end + timedelta(days=1),
        reference_date=reference,
        total_actual=timeline[-1].actual_cumulative if timeline else Decimal("0"),
        total_planned=planned_value_at(anchors, cycle_start, cycle_end),
        planned_to_date=planned_value_at(anchors, cycle_start, clamped_reference),
        points=[
            CreditCardCycleDayPoint(
                date=point.date,
                daily_spent=point.daily_spent,
                actual_cumulative=point.actual_cumulative,
                planned_cumulative=point.planned_cumulative,
                is_threshold=point.is_threshold,
            )
            for point in timeline
        ],
    )
