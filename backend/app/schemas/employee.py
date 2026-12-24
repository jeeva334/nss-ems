import re
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

WorkerCategory = Literal["Skilled", "Semi-Skilled", "Unskilled"]
EmployeeStatus = Literal["ACTIVE", "INACTIVE"]
Validity = Literal["VALID", "INVALID"]
_MOBILE = re.compile(r"^[6-9][0-9]{9}$")
_AADHAAR = re.compile(r"^[2-9][0-9]{11}$")
_IFSC = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")
_ACCOUNT = re.compile(r"^[0-9]{6,18}$")
_STATUTORY = re.compile(r"^[A-Z0-9/-]{4,30}$")
_COMPANY_TZ = ZoneInfo("Asia/Kolkata")

_VERHOEFF_D = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 2, 3, 4, 0, 6, 7, 8, 9, 5),
    (2, 3, 4, 0, 1, 7, 8, 9, 5, 6),
    (3, 4, 0, 1, 2, 8, 9, 5, 6, 7),
    (4, 0, 1, 2, 3, 9, 5, 6, 7, 8),
    (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
    (6, 5, 9, 8, 7, 1, 0, 4, 3, 2),
    (7, 6, 5, 9, 8, 2, 1, 0, 4, 3),
    (8, 7, 6, 5, 9, 3, 2, 1, 0, 4),
    (9, 8, 7, 6, 5, 4, 3, 2, 1, 0),
)
_VERHOEFF_P = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 5, 7, 6, 2, 8, 3, 0, 9, 4),
    (5, 8, 0, 3, 7, 9, 6, 1, 4, 2),
    (8, 9, 1, 6, 0, 4, 3, 5, 2, 7),
    (9, 4, 5, 3, 1, 2, 6, 8, 7, 0),
    (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
    (2, 7, 9, 3, 8, 0, 6, 4, 1, 5),
    (7, 0, 4, 6, 9, 1, 3, 2, 5, 8),
)
_VERHOEFF_INV = (0, 4, 3, 2, 1, 5, 6, 7, 8, 9)


def valid_aadhaar(value: str) -> bool:
    if not _AADHAAR.fullmatch(value):
        return False
    check = 0
    for index, digit in enumerate(reversed(value)):
        check = _VERHOEFF_D[check][_VERHOEFF_P[index % 8][int(digit)]]
    return check == 0


def _required_text(value: str, message: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError(message)
    return value


def _optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        return value
    value = value.strip()
    return value or None


def _blank_to_none(value):
    if isinstance(value, str) and not value.strip():
        return None
    return value


def _mobile(value: str) -> str:
    cleaned = re.sub(r"[\s()-]", "", value)
    if not _MOBILE.fullmatch(cleaned):
        raise ValueError("Enter a valid 10-digit Indian mobile number.")
    return cleaned


def _aadhaar(value: str) -> str:
    cleaned = re.sub(r"[\s-]", "", value)
    if not valid_aadhaar(cleaned):
        raise ValueError("Enter 12 digits with a valid Aadhaar checksum.")
    return cleaned


def _joining_date(value: date) -> date:
    if value > datetime.now(_COMPANY_TZ).date():
        raise ValueError("Date of joining cannot be in the future.")
    return value


def _ifsc(value: str | None) -> str | None:
    value = _optional_text(value)
    if value is not None:
        value = value.upper()
        if not _IFSC.fullmatch(value):
            raise ValueError("Enter a valid 11-character IFSC code.")
    return value


def _account(value: str | None) -> str | None:
    value = _optional_text(value)
    if value is not None and not _ACCOUNT.fullmatch(value):
        raise ValueError("Enter an account number containing 6 to 18 digits.")
    return value


def _statutory(value: str | None, field: str) -> str | None:
    value = _optional_text(value)
    if value is not None:
        value = value.upper()
        if not _STATUTORY.fullmatch(value):
            raise ValueError(f"Enter a valid {field} identifier.")
    return value


def _check_assignment(client_id: int | None, location: str | None, supervisor_id: int | None) -> None:
    if client_id is None and (location is not None or supervisor_id is not None):
        raise ValueError("Select a client before assigning a location or supervisor.")


class EmployeeCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    age: int | None = Field(default=None, ge=18, le=100)
    designation: str | None = Field(default=None, max_length=150)
    date_of_joining: date | None = None
    client_id: int | None = None
    location: str | None = Field(default=None, max_length=150)
    worker_category: WorkerCategory | None = None
    supervisor_id: int | None = None
    mobile_number: str | None = None
    aadhaar_number: str | None = None
    epfo_number: str | None = Field(default=None, max_length=30)
    esic_number: str | None = Field(default=None, max_length=30)
    bank_account_number: str | None = Field(default=None, max_length=18)
    ifsc_code: str | None = Field(default=None, max_length=11)
    is_active: bool = True

    @field_validator(
        "designation", "location", "worker_category", "mobile_number",
        "aadhaar_number", "epfo_number", "esic_number", "bank_account_number", "ifsc_code", mode="before",
    )
    @classmethod
    def _optional_text_fields(cls, value):
        return _optional_text(value)

    @field_validator("age", "date_of_joining", "client_id", "supervisor_id", mode="before")
    @classmethod
    def _empty_values(cls, value):
        return _blank_to_none(value)

    @field_validator("first_name", mode="before")
    @classmethod
    def _first_name(cls, value):
        if not isinstance(value, str):
            raise ValueError("Enter a first name.")
        return _required_text(value, "Enter a first name.")

    @field_validator("last_name", mode="before")
    @classmethod
    def _last_name(cls, value):
        if not isinstance(value, str):
            raise ValueError("Enter a last name.")
        return _required_text(value, "Enter a last name.")

    @field_validator("designation")
    @classmethod
    def _designation(cls, value):
        if value is not None and len(value) < 2:
            raise ValueError("Enter at least 2 characters.")
        return value

    @field_validator("date_of_joining")
    @classmethod
    def _date(cls, value):
        return _joining_date(value) if value is not None else None

    @field_validator("mobile_number")
    @classmethod
    def _mobile(cls, value):
        return _mobile(value) if value is not None else None

    @field_validator("aadhaar_number")
    @classmethod
    def _aadhaar(cls, value):
        return _aadhaar(value) if value is not None else None

    @field_validator("epfo_number")
    @classmethod
    def _epfo(cls, value):
        return _statutory(value, "EPFO")

    @field_validator("esic_number")
    @classmethod
    def _esic(cls, value):
        return _statutory(value, "ESIC")

    @field_validator("bank_account_number")
    @classmethod
    def _bank_account(cls, value):
        return _account(value)

    @field_validator("ifsc_code")
    @classmethod
    def _ifsc(cls, value):
        return _ifsc(value)

    @model_validator(mode="after")
    def _relationships(self):
        _check_assignment(self.client_id, self.location, self.supervisor_id)
        return self


class EmployeeUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_name: str | None = Field(default=None, max_length=80)
    last_name: str | None = Field(default=None, max_length=80)
    age: int | None = Field(default=None, ge=18, le=100)
    designation: str | None = Field(default=None, max_length=150)
    date_of_joining: date | None = None
    client_id: int | None = None
    location: str | None = Field(default=None, max_length=150)
    worker_category: WorkerCategory | None = None
    supervisor_id: int | None = None
    mobile_number: str | None = None
    aadhaar_number: str | None = None
    epfo_number: str | None = Field(default=None, max_length=30)
    esic_number: str | None = Field(default=None, max_length=30)
    bank_account_number: str | None = Field(default=None, max_length=18)
    ifsc_code: str | None = Field(default=None, max_length=11)
    is_active: bool | None = None

    @field_validator(
        "first_name", "last_name", "designation", "location", "worker_category", "mobile_number",
        "aadhaar_number", "epfo_number", "esic_number", "bank_account_number", "ifsc_code", mode="before",
    )
    @classmethod
    def _optional_fields(cls, value):
        return _optional_text(value)

    @field_validator("age", "date_of_joining", "client_id", "supervisor_id", "is_active", mode="before")
    @classmethod
    def _empty_values(cls, value):
        return _blank_to_none(value)

    @field_validator("first_name")
    @classmethod
    def _first_name(cls, value):
        if value is not None:
            return _required_text(value, "Enter a first name.")
        return value

    @field_validator("designation")
    @classmethod
    def _designation(cls, value):
        if value is not None:
            value = _required_text(value, "Enter a designation.")
            if len(value) < 2:
                raise ValueError("Enter at least 2 characters.")
        return value

    @field_validator("date_of_joining")
    @classmethod
    def _date(cls, value):
        return _joining_date(value) if value is not None else value

    @field_validator("mobile_number")
    @classmethod
    def _mobile(cls, value):
        return _mobile(value) if value is not None else None

    @field_validator("aadhaar_number")
    @classmethod
    def _aadhaar(cls, value):
        return _aadhaar(value) if value is not None else None

    @field_validator("epfo_number")
    @classmethod
    def _epfo(cls, value):
        return _statutory(value, "EPFO")

    @field_validator("esic_number")
    @classmethod
    def _esic(cls, value):
        return _statutory(value, "ESIC")

    @field_validator("bank_account_number")
    @classmethod
    def _bank_account(cls, value):
        return _account(value)

    @field_validator("ifsc_code")
    @classmethod
    def _ifsc(cls, value):
        return _ifsc(value)

    @model_validator(mode="after")
    def _relationships(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


class EmployeeListItem(BaseModel):
    id: int
    employee_code: str
    full_name: str
    designation: str | None
    client_id: int | None
    client_name: str | None
    location: str | None
    worker_category: WorkerCategory | None
    supervisor_name: str | None
    mobile_masked: str | None
    validity: Validity
    is_valid: bool
    status: EmployeeStatus
    is_active: bool


class EmployeeListOut(BaseModel):
    items: list[EmployeeListItem]
    total: int
    page: int
    page_size: int
    total_pages: int


class EmployeeDetailOut(BaseModel):
    id: int
    employee_code: str
    first_name: str | None
    last_name: str | None
    full_name: str
    age: int | None
    designation: str | None
    date_of_joining: date | None
    client_id: int | None
    client_name: str | None
    location: str | None
    worker_category: WorkerCategory | None
    supervisor_id: int | None
    supervisor_name: str | None
    supervisor_employee_id: str | None
    mobile_number: str | None
    aadhaar_masked: str | None
    epfo_masked: str | None
    esic_masked: str | None
    bank_account_masked: str | None
    ifsc_code: str | None
    validity: Validity
    is_valid: bool
    missing_fields: list[str]
    status: EmployeeStatus
    is_active: bool
    created_at: datetime
    updated_at: datetime
    created_by: str | None
    updated_by: str | None
