from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

AttendanceStatus = Literal["P", "A", "WO", "L", "H"]
AttendanceScope = Literal["all_eligible_employees", "selected_employees"]


class AttendanceClientOption(BaseModel):
    id: int
    client_name: str
    is_active: bool


class AttendanceEmployee(BaseModel):
    id: int
    employee_code: str
    full_name: str
    worker_category: str | None
    is_active: bool
    date_of_joining: date | None
    eligible_on_selected_date: bool


class AttendanceRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    employee_id: int
    attendance_date: date
    status: AttendanceStatus
    duty_hours: Decimal
    overtime_hours: Decimal
    updated_at: datetime


class AttendanceSummary(BaseModel):
    total_employees: int = 0
    present: int = 0
    absent: int = 0
    weekly_off: int = 0
    leave: int = 0
    holiday: int = 0
    not_marked: int = 0


class MonthlyAttendanceSummary(BaseModel):
    total_employee_days: int = 0
    present: int = 0
    absent: int = 0
    weekly_off: int = 0
    leave: int = 0
    holiday: int = 0
    not_marked: int = 0


class AttendanceReport(BaseModel):
    client_id: int
    client_name: str
    month: int
    year: int
    days_in_month: int
    selected_date: date
    today: date
    timezone: str = "Asia/Kolkata"
    employees: list[AttendanceEmployee]
    records: list[AttendanceRecordOut]
    daily_summary: AttendanceSummary
    monthly_summary: MonthlyAttendanceSummary
    snapshot_token: str
    snapshot_tokens: dict[str, str]


class AttendanceExpectedRecord(BaseModel):
    employee_id: int = Field(ge=1)
    updated_at: datetime


class AttendanceBulkIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_id: int = Field(ge=1)
    attendance_date: date
    status: AttendanceStatus | None
    scope: AttendanceScope
    employee_ids: list[int] | None = Field(default=None, max_length=5000)
    expected_snapshot: str = Field(pattern=r"^[0-9a-f]{64}$")

    @model_validator(mode="after")
    def _scope(self):
        if self.scope == "selected_employees":
            if not self.employee_ids:
                raise ValueError("Select at least one employee.")
            if len(set(self.employee_ids)) != len(self.employee_ids):
                raise ValueError("An employee can only be selected once.")
        elif self.employee_ids:
            raise ValueError("Employee IDs are only accepted for selected-employee actions.")
        return self


class AttendanceRecordUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_id: int = Field(ge=1)
    employee_id: int = Field(ge=1)
    attendance_date: date
    status: AttendanceStatus | None
    expected_snapshot: str = Field(pattern=r"^[0-9a-f]{64}$")
    duty_hours: Decimal | None = Field(default=None, ge=0, le=24, max_digits=5, decimal_places=2)
    overtime_hours: Decimal | None = Field(default=None, ge=0, le=24, max_digits=5, decimal_places=2)


class AttendanceBulkOut(BaseModel):
    created: int
    updated: int
    cleared: int
    skipped: int
    affected: int
    overwritten: int
