from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class InvestmentTypeCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class InvestmentTypeUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)


class InvestmentTypeRead(BaseModel):
    id: int
    code: str
    name: str
    investments_count: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)
