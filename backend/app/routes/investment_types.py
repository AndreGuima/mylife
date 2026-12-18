from core.dependencies import get_current_user
from database import get_db
from fastapi import APIRouter, Depends, HTTPException, status
from models.investment import Investment
from models.investment_type import InvestmentType
from models.user import User
from schemas.investment_type import (
    InvestmentTypeCreate,
    InvestmentTypeRead,
    InvestmentTypeUpdate,
)
from services.investment_types import (
    ensure_default_investment_types,
    generate_unique_code,
)
from sqlalchemy import func
from sqlalchemy.orm import Session

router = APIRouter(prefix="/investment-types", tags=["Investment Types"])


def _count_investments(db: Session, user_id: int, type_id: int) -> int:
    return (
        db.query(func.count(Investment.id))
        .filter(Investment.user_id == user_id, Investment.investment_type_id == type_id)
        .scalar()
        or 0
    )


def _to_response(item: InvestmentType, investments_count: int) -> InvestmentTypeRead:
    return InvestmentTypeRead(
        id=item.id,
        code=item.code,
        name=item.name,
        investments_count=investments_count,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _get_user_type_or_404(db: Session, user_id: int, type_id: int) -> InvestmentType:
    item = (
        db.query(InvestmentType)
        .filter(InvestmentType.id == type_id, InvestmentType.user_id == user_id)
        .first()
    )
    if not item:
        raise HTTPException(
            status_code=404, detail="Tipo de investimento não encontrado"
        )
    return item


def _clean_name(value: str) -> str:
    clean = " ".join(value.split())
    if not clean:
        raise HTTPException(status_code=400, detail="Nome é obrigatório")
    return clean


def _ensure_name_available(
    db: Session, user_id: int, name: str, exclude_id: int | None = None
) -> None:
    query = db.query(InvestmentType.id).filter(
        InvestmentType.user_id == user_id,
        func.lower(InvestmentType.name) == name.lower(),
    )
    if exclude_id is not None:
        query = query.filter(InvestmentType.id != exclude_id)
    if query.first():
        raise HTTPException(status_code=400, detail="Tipo de investimento já existe")


@router.get("", response_model=list[InvestmentTypeRead])
def list_investment_types(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ensure_default_investment_types(db, user.id)
    db.commit()

    counts = dict(
        db.query(Investment.investment_type_id, func.count(Investment.id))
        .filter(Investment.user_id == user.id)
        .group_by(Investment.investment_type_id)
        .all()
    )
    items = (
        db.query(InvestmentType)
        .filter(InvestmentType.user_id == user.id)
        .order_by(InvestmentType.name.asc(), InvestmentType.id.asc())
        .all()
    )
    return [_to_response(item, counts.get(item.id, 0)) for item in items]


@router.post("", status_code=status.HTTP_201_CREATED, response_model=InvestmentTypeRead)
def create_investment_type(
    payload: InvestmentTypeCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ensure_default_investment_types(db, user.id)
    name = _clean_name(payload.name)
    _ensure_name_available(db, user.id, name)

    item = InvestmentType(
        user_id=user.id,
        code=generate_unique_code(db, user.id, name),
        name=name,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _to_response(item, 0)


@router.patch("/{type_id}", response_model=InvestmentTypeRead)
def update_investment_type(
    type_id: int,
    payload: InvestmentTypeUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = _get_user_type_or_404(db, user.id, type_id)

    if payload.name is not None:
        name = _clean_name(payload.name)
        _ensure_name_available(db, user.id, name, exclude_id=type_id)
        # O code é estável: renomear não quebra dashboards nem filtros.
        item.name = name

    db.commit()
    db.refresh(item)
    return _to_response(item, _count_investments(db, user.id, type_id))


@router.delete("/{type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_investment_type(
    type_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = _get_user_type_or_404(db, user.id, type_id)
    in_use = _count_investments(db, user.id, type_id)
    if in_use:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Tipo em uso por {in_use} investimento(s). "
                "Altere o tipo desses investimentos antes de remover."
            ),
        )
    remaining = (
        db.query(func.count(InvestmentType.id))
        .filter(InvestmentType.user_id == user.id, InvestmentType.id != type_id)
        .scalar()
    )
    if not remaining:
        raise HTTPException(
            status_code=400,
            detail="Mantenha pelo menos um tipo de investimento cadastrado.",
        )
    db.delete(item)
    db.commit()
    return None
