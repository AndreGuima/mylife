from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ContributionStatusLiteral = Literal["planned", "done", "skipped"]


class InvestmentContributionCreate(BaseModel):
    description: str = Field(min_length=1, max_length=255)
    planned_date: date
    planned_value: Decimal = Field(gt=0, decimal_places=2)
    notes: str | None = Field(default=None, max_length=500)
    is_reallocation: bool = False
    # Cria uma série mensal a partir de planned_date (1 = apenas este aporte).
    repeat_months: int = Field(default=1, ge=1, le=120)


class InvestmentContributionUpdate(BaseModel):
    description: str | None = Field(default=None, min_length=1, max_length=255)
    planned_date: date | None = None
    planned_value: Decimal | None = Field(default=None, gt=0, decimal_places=2)
    notes: str | None = Field(default=None, max_length=500)
    status: ContributionStatusLiteral | None = None
    is_reallocation: bool | None = None
    realized_date: date | None = None
    realized_value: Decimal | None = Field(default=None, gt=0, decimal_places=2)


class InvestmentContributionComplete(BaseModel):
    realized_date: date
    realized_value: Decimal | None = Field(default=None, gt=0, decimal_places=2)


class InvestmentContributionRead(BaseModel):
    id: int
    description: str
    planned_date: date
    planned_value: Decimal
    status: ContributionStatusLiteral
    realized_date: date | None = None
    realized_value: Decimal | None = None
    notes: str | None = None
    is_reallocation: bool = False
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)
