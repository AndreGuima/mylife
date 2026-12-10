import calendar
from datetime import date

from core.dependencies import get_current_user
from database import get_db
from fastapi import APIRouter, Depends, HTTPException, status
from models.bank_account_transaction import TransactionType
from models.expense import Expense
from models.expense_category import ExpenseCategory
from models.recurring_expense import RecurringExpense
from models.user import User
from routes.expenses import _get_user_account_or_400, _get_user_expense_or_404
from routes.expenses import _to_response as _expense_to_response
from schemas.expense import ExpenseRead
from schemas.recurring_expense import (
    RecurringExpenseCreate,
    RecurringExpenseLaunch,
    RecurringExpenseRead,
    RecurringExpenseUpdate,
)
from services.bank_account_ledger import apply_account_delta, to_money_decimal
from services.dream_financial_progress import sync_dream_milestone_financial_progress
from services.patrimony_snapshot_service import capture_patrimony_snapshot
from services.transaction_scope import transaction_scope
from sqlalchemy.orm import Session, joinedload

router = APIRouter(prefix="/recurring-expenses", tags=["Recurring Expenses"])


def _month_key(value: date) -> str:
    return f"{value.year:04d}-{value.month:02d}"


def _launched_months_by_item(
    db: Session, user_id: int, item_ids: list[int]
) -> dict[int, list[str]]:
    """Months ("YYYY-MM") that already have a real expense linked to each item."""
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
    months: dict[int, set[str]] = {}
    for item_id, launch_date in rows:
        months.setdefault(item_id, set()).add(_month_key(launch_date))
    return {item_id: sorted(keys) for item_id, keys in months.items()}


def _to_response(
    item: RecurringExpense, launched_months: list[str] | None = None
) -> RecurringExpenseRead:
    return RecurringExpenseRead(
        id=item.id,
        description=item.description,
        value=item.value,
        expense_category_id=item.expense_category_id,
        expense_category_name=item.expense_category.name,
        due_day=item.due_day,
        start_date=item.start_date,
        is_active=item.is_active,
        launched_months=launched_months or [],
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _get_user_item_or_404(db: Session, user_id: int, item_id: int) -> RecurringExpense:
    item = (
        db.query(RecurringExpense)
        .options(joinedload(RecurringExpense.expense_category))
        .filter(RecurringExpense.id == item_id, RecurringExpense.user_id == user_id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Despesa recorrente não encontrada")
    return item


def _validate_category_belongs_to_user(
    db: Session, user_id: int, category_id: int
) -> None:
    category = (
        db.query(ExpenseCategory.id)
        .filter(ExpenseCategory.id == category_id, ExpenseCategory.user_id == user_id)
        .first()
    )
    if not category:
        raise HTTPException(status_code=400, detail="Categoria inválida")


def _clean_description(value: str) -> str:
    clean = value.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Descrição é obrigatória")
    return clean


@router.get("", response_model=list[RecurringExpenseRead])
def list_recurring_expenses(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    items = (
        db.query(RecurringExpense)
        .options(joinedload(RecurringExpense.expense_category))
        .filter(RecurringExpense.user_id == user.id)
        .order_by(
            RecurringExpense.is_active.desc(),
            RecurringExpense.description.asc(),
            RecurringExpense.id.asc(),
        )
        .all()
    )
    launched = _launched_months_by_item(db, user.id, [item.id for item in items])
    return [_to_response(item, launched.get(item.id)) for item in items]


@router.post(
    "", status_code=status.HTTP_201_CREATED, response_model=RecurringExpenseRead
)
def create_recurring_expense(
    payload: RecurringExpenseCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _validate_category_belongs_to_user(db, user.id, payload.expense_category_id)
    item = RecurringExpense(
        user_id=user.id,
        description=_clean_description(payload.description),
        value=payload.value,
        expense_category_id=payload.expense_category_id,
        due_day=payload.due_day,
        start_date=payload.start_date,
        is_active=payload.is_active,
    )
    db.add(item)
    db.commit()
    return _to_response(_get_user_item_or_404(db, user.id, item.id))


@router.patch("/{item_id}", response_model=RecurringExpenseRead)
def update_recurring_expense(
    item_id: int,
    payload: RecurringExpenseUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = _get_user_item_or_404(db, user.id, item_id)
    data = payload.model_dump(exclude_unset=True)

    for field in ("description", "value", "expense_category_id", "start_date"):
        if field in data and data[field] is None:
            raise HTTPException(status_code=400, detail=f"{field} não pode ser nulo")
    if data.get("is_active", True) is None:
        raise HTTPException(status_code=400, detail="is_active não pode ser nulo")

    if "description" in data:
        data["description"] = _clean_description(data["description"])
    if "expense_category_id" in data:
        _validate_category_belongs_to_user(db, user.id, data["expense_category_id"])

    for field, value in data.items():
        setattr(item, field, value)

    db.commit()
    db.expire_all()
    launched = _launched_months_by_item(db, user.id, [item_id])
    return _to_response(
        _get_user_item_or_404(db, user.id, item_id), launched.get(item_id)
    )


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recurring_expense(
    item_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = _get_user_item_or_404(db, user.id, item_id)
    db.delete(item)
    db.commit()
    return None


@router.post(
    "/{item_id}/launch",
    status_code=status.HTTP_201_CREATED,
    response_model=ExpenseRead,
)
def launch_recurring_expense(
    item_id: int,
    payload: RecurringExpenseLaunch,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Cria a despesa real do mês, debitando a conta bancária escolhida."""
    with transaction_scope(db):
        item = _get_user_item_or_404(db, user.id, item_id)

        launch_date = payload.launch_date
        month_start = launch_date.replace(day=1)
        month_end = launch_date.replace(
            day=calendar.monthrange(launch_date.year, launch_date.month)[1]
        )
        already_launched = (
            db.query(Expense.id)
            .filter(
                Expense.user_id == user.id,
                Expense.recurring_expense_id == item.id,
                Expense.launch_date >= month_start,
                Expense.launch_date <= month_end,
            )
            .first()
        )
        if already_launched:
            raise HTTPException(
                status_code=400,
                detail="Esta despesa recorrente já foi lançada neste mês",
            )

        account = _get_user_account_or_400(
            db,
            user.id,
            payload.bank_account_id,
            for_update=True,
            require_payments_enabled=True,
        )
        value = payload.value if payload.value is not None else item.value
        apply_account_delta(
            db,
            user_id=user.id,
            account=account,
            delta=-to_money_decimal(value),
            transaction_type=TransactionType.EXPENSE,
            description=f"Despesa: {item.description}",
        )

        expense = Expense(
            user_id=user.id,
            value=value,
            description=item.description,
            expense_category_id=item.expense_category_id,
            payment_method="debit",
            bank_account_id=account.id,
            credit_card_id=None,
            recurring_expense_id=item.id,
            launch_date=launch_date,
        )
        db.add(expense)
        db.flush()

        if account.objective_dream_id is not None:
            sync_dream_milestone_financial_progress(
                db, user.id, account.objective_dream_id
            )
            capture_patrimony_snapshot(db, user.id)
    db.expire_all()
    db.commit()

    created = _get_user_expense_or_404(db, user.id, expense.id)
    return _expense_to_response(created)
