from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.constants import WORKER_CATEGORIES

WorkerCategory = Literal["Skilled", "Semi-Skilled", "Unskilled"]


class WageValues(BaseModel):
    model_config = ConfigDict(extra="forbid")

    daily_wages: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    basic_rate: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    da_rate: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    ot_wage: Decimal = Field(ge=0, max_digits=12, decimal_places=2)

    @field_validator("daily_wages", "basic_rate", "da_rate", "ot_wage")
    @classmethod
    def finite_decimal(cls, value: Decimal) -> Decimal:
        if not value.is_finite():
            raise ValueError("Enter a finite monetary amount.")
        return value


class ZoneWageInput(WageValues):
    worker_category: WorkerCategory


class ZoneWageConfigUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rates: list[ZoneWageInput] = Field(min_length=3, max_length=3)

    @model_validator(mode="after")
    def all_categories_once(self):
        categories = [rate.worker_category for rate in self.rates]
        if len(set(categories)) != 3 or set(categories) != set(WORKER_CATEGORIES):
            raise ValueError("Provide exactly one wage configuration for each worker category.")
        return self


class ZoneRateOut(BaseModel):
    worker_category: WorkerCategory
    daily_wages: Decimal | None = None
    basic_rate: Decimal | None = None
    da_rate: Decimal | None = None
    ot_wage: Decimal | None = None


class ZoneOut(BaseModel):
    id: int
    code: str
    name: str
    created_at: datetime
    updated_at: datetime | None
    configured: bool
    rates: list[ZoneRateOut]


class ZoneListOut(BaseModel):
    items: list[ZoneOut]
