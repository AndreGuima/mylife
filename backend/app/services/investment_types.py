import re
import unicodedata

from fastapi import HTTPException
from models.investment_type import InvestmentType
from sqlalchemy.orm import Session

# Tipos criados automaticamente para todo usuário sem nenhum tipo cadastrado.
# Os codes "stock" e "fii" são usados pelos dashboards de investimentos.
DEFAULT_INVESTMENT_TYPES: tuple[tuple[str, str], ...] = (
    ("stock", "Ação"),
    ("fii", "FII"),
)

CODE_MAX_LENGTH = 40


def slugify_code(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value or "")
    ascii_text = normalized.encode("ascii", "ignore").decode("ascii").lower()
    slug = re.sub(r"[^a-z0-9]+", "_", ascii_text).strip("_")
    return slug[:CODE_MAX_LENGTH] or "tipo"


def ensure_default_investment_types(db: Session, user_id: int) -> None:
    has_any = (
        db.query(InvestmentType.id).filter(InvestmentType.user_id == user_id).first()
    )
    if has_any:
        return
    for code, name in DEFAULT_INVESTMENT_TYPES:
        db.add(InvestmentType(user_id=user_id, code=code, name=name))
    db.flush()


def generate_unique_code(db: Session, user_id: int, name: str) -> str:
    base = slugify_code(name)
    existing = {
        code
        for (code,) in db.query(InvestmentType.code)
        .filter(InvestmentType.user_id == user_id)
        .all()
    }
    if base not in existing:
        return base
    suffix = 2
    while True:
        tail = f"_{suffix}"
        candidate = f"{base[: CODE_MAX_LENGTH - len(tail)]}{tail}"
        if candidate not in existing:
            return candidate
        suffix += 1


def resolve_investment_type(
    db: Session,
    user_id: int,
    *,
    investment_type_id: int | None = None,
    code: str | None = None,
) -> InvestmentType:
    """Resolve o tipo do usuário por id (preferencial) ou pelo code legado."""
    ensure_default_investment_types(db, user_id)
    query = db.query(InvestmentType).filter(InvestmentType.user_id == user_id)
    if investment_type_id is not None:
        item = query.filter(InvestmentType.id == investment_type_id).first()
    elif code:
        item = query.filter(InvestmentType.code == code.strip().lower()).first()
    else:
        raise HTTPException(
            status_code=400, detail="Tipo de investimento é obrigatório"
        )

    if not item:
        raise HTTPException(status_code=400, detail="Tipo de investimento inválido")
    return item
