from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class RecurringExpenseCreate(BaseModel):
    description: str = Field(min_length=1, max_length=255)
    value: Decimal = Field(gt=0, decimal_places=2)
    expense_category_id: int
    due_day: int | None = Field(default=None, ge=1, le=31)
    start_date: date
    is_active: bool = True


class RecurringExpenseUpdate(BaseModel):
    description: str | None = Field(default=None, min_length=1, max_length=255)
    value: Decimal | None = Field(default=None, gt=0, decimal_places=2)
    expense_category_id: int | None = None
    due_day: int | None = Field(default=None, ge=1, le=31)
    start_date: date | None = None
    is_active: bool | None = None


class RecurringExpenseRead(BaseModel):
    id: int
    description: str
    value: Decimal
    expense_category_id: int
    expense_category_name: str
    due_day: int | None = None
    start_date: date
    is_active: bool
    launched_months: list[str] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class RecurringExpenseLaunch(BaseModel):
    bank_account_id: int
    launch_date: date
    value: Decimal | None = Field(default=None, gt=0, decimal_places=2)
