import calendar
from datetime import date

from core.dependencies import get_current_user
from database import get_db
from fastapi import APIRouter, Depends, HTTPException, status
from models.investment_contribution import ContributionStatus, InvestmentContribution
from models.user import User
from schemas.investment_contribution import (
    InvestmentContributionComplete,
    InvestmentContributionCreate,
    InvestmentContributionRead,
    InvestmentContributionUpdate,
)
from sqlalchemy.orm import Session

router = APIRouter(
    prefix="/investment-contributions", tags=["Investment Contributions"]
)


def add_months(value: date, months: int) -> date:
    """Soma meses preservando o dia, limitado ao último dia do mês destino."""
    month_index = value.month - 1 + months
    year = value.year + month_index // 12
    month = month_index % 12 + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def _clean_text(value: str, field_label: str) -> str:
    clean = value.strip()
    if not clean:
        raise HTTPException(status_code=400, detail=f"{field_label} é obrigatória")
    return clean


def _clean_notes(value: str | None) -> str | None:
    if value is None:
        return None
    clean = value.strip()
    return clean or None


def _get_user_item_or_404(
    db: Session, user_id: int, item_id: int
) -> InvestmentContribution:
    item = (
        db.query(InvestmentContribution)
        .filter(
            InvestmentContribution.id == item_id,
            InvestmentContribution.user_id == user_id,
        )
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Aporte não encontrado")
    return item


@router.get("", response_model=list[InvestmentContributionRead])
def list_investment_contributions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return (
        db.query(InvestmentContribution)
        .filter(InvestmentContribution.user_id == user.id)
        .order_by(
            InvestmentContribution.planned_date.asc(),
            InvestmentContribution.id.asc(),
        )
        .all()
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=list[InvestmentContributionRead],
)
def create_investment_contributions(
    payload: InvestmentContributionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Cria um compromisso de aporte, ou uma série mensal com repeat_months."""
    description = _clean_text(payload.description, "Descrição")
    notes = _clean_notes(payload.notes)
    items = [
        InvestmentContribution(
            user_id=user.id,
            description=description,
            planned_date=add_months(payload.planned_date, offset),
            planned_value=payload.planned_value,
            status=ContributionStatus.planned.value,
            notes=notes,
            is_reallocation=payload.is_reallocation,
        )
        for offset in range(payload.repeat_months)
    ]
    db.add_all(items)
    db.commit()
    for item in items:
        db.refresh(item)
    return items


@router.patch("/{item_id}", response_model=InvestmentContributionRead)
def update_investment_contribution(
    item_id: int,
    payload: InvestmentContributionUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = _get_user_item_or_404(db, user.id, item_id)
    data = payload.model_dump(exclude_unset=True)

    for field in (
        "description",
        "planned_date",
        "planned_value",
        "status",
        "is_reallocation",
    ):
        if field in data and data[field] is None:
            raise HTTPException(status_code=400, detail=f"{field} não pode ser nulo")

    if "description" in data:
        data["description"] = _clean_text(data["description"], "Descrição")
    if "notes" in data:
        data["notes"] = _clean_notes(data["notes"])

    for field, value in data.items():
        setattr(item, field, value)

    if item.status == ContributionStatus.done.value:
        if item.realized_date is None:
            item.realized_date = item.planned_date
        if item.realized_value is None:
            item.realized_value = item.planned_value
    else:
        # Planejado ou pulado não guardam dados de realização.
        item.realized_date = None
        item.realized_value = None

    db.commit()
    db.refresh(item)
    return item


@router.post("/{item_id}/complete", response_model=InvestmentContributionRead)
def complete_investment_contribution(
    item_id: int,
    payload: InvestmentContributionComplete,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Marca o compromisso como aportado, registrando data e valor reais."""
    item = _get_user_item_or_404(db, user.id, item_id)
    item.status = ContributionStatus.done.value
    item.realized_date = payload.realized_date
    item.realized_value = (
        payload.realized_value
        if payload.realized_value is not None
        else item.planned_value
    )
    db.commit()
    db.refresh(item)
    return item


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_investment_contribution(
    item_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = _get_user_item_or_404(db, user.id, item_id)
    db.delete(item)
    db.commit()
    return None
