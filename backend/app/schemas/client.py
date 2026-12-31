import re
from datetime import datetime

from pydantic import AliasChoices, BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.constants import INDIAN_STATES_UTS

GSTIN_PATTERN = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
PINCODE_PATTERN = re.compile(r"^[0-9]{6}$")
PHONE_PATTERN = re.compile(r"^[6-9][0-9]{9}$")


def _blank_to_none(v):
    return None if isinstance(v, str) and not v.strip() else v


def normalize_indian_mobile(value: str) -> str:
    digits = re.sub(r"[\s\-()]", "", value)
    if not PHONE_PATTERN.fullmatch(digits):
        raise ValueError("Enter a valid 10-digit Indian mobile number.")
    return digits


class ClientFields(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    client_name: str = Field(min_length=2, max_length=200)
    legal_name: str = Field(min_length=2, max_length=200)
    # Backward-compatible aliases reuse the existing unique client_code column.
    reference_no: str | None = Field(
    default=None,
    max_length=500,
    validation_alias=AliasChoices("reference_no", "client_code")
)
    gstin: str | None = Field(default=None, max_length=15)
    address_line1: str | None = Field(default=None, max_length=500,
                                    validation_alias=AliasChoices("address_line1", "address"))
    address_line2: str | None = Field(default=None, max_length=500)
    location: str | None = Field(default=None, max_length=150)
    zone: str = Field(min_length=1, max_length=100)
    state: str | None = Field(default=None, max_length=50)
    pincode: str | None = Field(default=None, max_length=6)
    
    email: EmailStr | None = Field(default=None,
                                validation_alias=AliasChoices("email", "contact_email"))
    phone: str | None = Field(
    default=None,
    validation_alias=AliasChoices("phone", "contact_phone")
)
    is_active: bool = True
    services: str | None = Field(default=None, max_length=2000)
    # Kept for older API clients; the Add Client form does not collect a contact person.
    contact_name: str | None = Field(default=None, max_length=150)

    @field_validator("reference_no", "gstin", "address_line1", "address_line2", "location", "state", "pincode",
                "email", "services", "contact_name", "phone", mode="before")
    @classmethod
    def _blank(cls, v):
        return _blank_to_none(v)

    @field_validator("client_name", "legal_name")
    @classmethod
    def _required_names(cls, v):
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Enter at least 2 characters.")
        return v

    @field_validator("reference_no")
    @classmethod
    def _reference(cls, v):
        if v is None:
            return v
        return v.strip().upper()

    @field_validator("gstin")
    @classmethod
    def _gstin(cls, v):
        if v is None:
            return v
        v = v.strip().upper()
        if not GSTIN_PATTERN.fullmatch(v):
            raise ValueError("Enter a valid 15-character GSTIN.")
        return v

    @field_validator("zone")
    @classmethod
    def _zone(cls, v):
        v = v.strip()
        if not v:
            raise ValueError("Select a zone.")
        return v

    @field_validator("state")
    @classmethod
    def _state(cls, v):
        if v is not None:
            v = v.strip()
            if v not in INDIAN_STATES_UTS:
                raise ValueError("Select a supported Indian state or union territory.")
        return v

    @field_validator("pincode")
    @classmethod
    def _pincode(cls, v):
        if v is not None:
            v = v.strip()
            if not PINCODE_PATTERN.fullmatch(v):
                raise ValueError("Enter a 6-digit pincode.")
        return v

    @field_validator("email", mode="before")
    @classmethod
    def _email(cls, v):
        v = _blank_to_none(v)
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("phone")
    @classmethod
    def _phone(cls, v):
        return normalize_indian_mobile(v) if v is not None else None

    @field_validator("reference_no", "services", "address_line1", "address_line2", "location", "contact_name")
    @classmethod
    def _trim_optional_text(cls, v):
        return v.strip() if isinstance(v, str) else v


class ClientCreate(ClientFields):
    pass


class ClientUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    client_name: str | None = Field(default=None, min_length=2, max_length=200)
    legal_name: str | None = Field(default=None, min_length=2, max_length=200)
    gstin: str | None = Field(default=None, max_length=15)
    address_line1: str | None = Field(default=None, max_length=500,
                                      validation_alias=AliasChoices("address_line1", "address"))
    address_line2: str | None = Field(default=None, max_length=500)
    location: str | None = Field(default=None, max_length=150)
    zone: str | None = Field(default=None, min_length=1, max_length=100)
    state: str | None = Field(default=None, max_length=50)
    pincode: str | None = Field(default=None, max_length=6)
    email: EmailStr | None = Field(default=None, validation_alias=AliasChoices("email", "contact_email"))
    phone: str | None = Field(default=None, validation_alias=AliasChoices("phone", "contact_phone"))
    services: str | None = Field(default=None, max_length=2000)
    contact_name: str | None = Field(default=None, max_length=150)
    reference_no: str | None = Field(
    default=None,
    max_length=500,
    validation_alias=AliasChoices("reference_no", "client_code"),
)
    

    @field_validator("legal_name", "reference_no","gstin", "address_line1", "address_line2", "location", "zone", "state", "pincode",
                     "email", "phone", "services", "contact_name", mode="before")
    @classmethod
    def _blank(cls, v):
        return _blank_to_none(v)

    @field_validator("client_name", "legal_name")
    @classmethod
    def _name(cls, v):
        if v is not None:
            v = v.strip()
            if len(v) < 2:
                raise ValueError("Enter at least 2 characters.")
        return v

    @field_validator("gstin")
    @classmethod
    def _gstin(cls, v):
        if v is not None:
            v = v.strip().upper()
            if not GSTIN_PATTERN.fullmatch(v):
                raise ValueError("Enter a valid 15-character GSTIN.")
        return v

    @field_validator("zone")
    @classmethod
    def _zone(cls, v):
        if v is not None:
            v = v.strip()
            if not v:
                raise ValueError("Select a zone.")
        return v

    @field_validator("state")
    @classmethod
    def _state(cls, v):
        if v is not None and v.strip() not in INDIAN_STATES_UTS:
            raise ValueError("Select a supported Indian state or union territory.")
        return v.strip() if v is not None else v

    @field_validator("pincode")
    @classmethod
    def _pincode(cls, v):
        if v is not None:
            v = v.strip()
            if not PINCODE_PATTERN.fullmatch(v):
                raise ValueError("Enter a 6-digit pincode.")
        return v

    @field_validator("email", mode="before")
    @classmethod
    def _email(cls, v):
        v = _blank_to_none(v)
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("phone")
    @classmethod
    def _phone(cls, v):
        return normalize_indian_mobile(v) if v is not None else v

    @field_validator("reference_no","services", "address_line1", "address_line2", "location", "contact_name")
    @classmethod
    def _trim_optional_text(cls, v):
        return v.strip() if isinstance(v, str) else v


class ClientStatusUpdate(BaseModel):
    status: str

    @field_validator("status")
    @classmethod
    def _status(cls, v):
        if v not in ("ACTIVE", "INACTIVE"):
            raise ValueError("Status must be ACTIVE or INACTIVE.")
        return v


class ManagerAssign(BaseModel):
    manager_id: int | None
    reassign: bool = False  # must be true to move a client away from its current Manager


class SupervisorManagerAssign(BaseModel):
    manager_id: int | None
    clear_client: bool = False  # must be true to drop a client that belongs to the old Manager


class SupervisorClientAssign(BaseModel):
    client_id: int | None


class PersonBrief(BaseModel):
    id: int
    employee_id: str
    full_name: str


class ClientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    client_code: str | None = None
    reference_no: str | None = None
    client_name: str
    legal_name: str | None = None
    gstin: str | None = None
    address: str | None = None
    address_line1: str | None = None
    address_line2: str | None = None
    location: str | None = None
    zone: str | None = None
    state: str | None = None
    pincode: str | None = None
    contact_name: str | None = None
    contact_email: str | None = None
    email: str | None = None
    contact_phone: str | None = None
    phone: str | None = None
    services: str | None = None
    is_active: bool
    manager_id: int | None = None
    manager: PersonBrief | None = None
    status: str
    created_at: datetime
    updated_at: datetime


class ClientListOut(BaseModel):
    items: list[ClientOut]
    total: int
    page: int
    page_size: int


class ClientDetailOut(BaseModel):
    client: ClientOut
    supervisors: list[PersonBrief]
