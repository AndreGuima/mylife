from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class InvestmentCreate(BaseModel):
    investment_type_id: int | None = None
    # Legado: code do tipo (ex.: "stock", "fii"). Use investment_type_id.
    asset_type: str | None = Field(default=None, max_length=40)
    sector: str | None = Field(default=None, max_length=120)
    ticker: str = Field(min_length=1, max_length=30)
    name: str | None = Field(default=None, max_length=255)
    quantity: Decimal = Field(gt=0, decimal_places=4)
    average_price: Decimal = Field(ge=0, decimal_places=4)

    @model_validator(mode="after")
    def _require_type(self):
        if self.investment_type_id is None and not (self.asset_type or "").strip():
            raise ValueError("Informe investment_type_id")
        return self


class InvestmentUpdate(BaseModel):
    investment_type_id: int | None = None
    asset_type: str | None = Field(default=None, max_length=40)
    sector: str | None = Field(default=None, max_length=120)
    ticker: str | None = Field(default=None, min_length=1, max_length=30)
    name: str | None = Field(default=None, max_length=255)
    quantity: Decimal | None = Field(default=None, gt=0, decimal_places=4)
    average_price: Decimal | None = Field(default=None, ge=0, decimal_places=4)


class InvestmentRead(BaseModel):
    id: int
    investment_type_id: int
    investment_type_name: str
    asset_type: str
    sector: str
    ticker: str
    name: str
    quantity: Decimal
    average_price: Decimal
    current_price: Decimal | None = None
    price_updated_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class InvestmentPriceHistoryRead(BaseModel):
    id: int
    ticker: str
    price: Decimal
    currency: str
    source: str
    captured_at: datetime

    model_config = ConfigDict(from_attributes=True)


class InvestmentPriceSyncResult(BaseModel):
    synced_investments: int
    synced_tickers: int
    captured_at: datetime
