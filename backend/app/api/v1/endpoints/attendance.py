from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.constants import ADMIN, MANAGER, SUPERVISOR
from app.db.session import get_db
from app.models import User
from app.schemas.attendance import (AttendanceBulkIn, AttendanceBulkOut, AttendanceClientOption,
                                    AttendanceRecordOut, AttendanceRecordUpdateIn, AttendanceReport)
from app.services import attendance_service

router = APIRouter(prefix="/attendance", tags=["attendance"])
attendance_roles = require_roles(ADMIN, MANAGER, SUPERVISOR)


@router.get("/clients", response_model=list[AttendanceClientOption])
def list_attendance_clients(db: Session = Depends(get_db), actor: User = Depends(attendance_roles)):
    return attendance_service.list_clients(db, actor)


@router.get("", response_model=AttendanceReport)
def get_attendance(
    client_id: Annotated[int, Query(ge=1)],
    month: Annotated[int, Query(ge=1, le=12)],
    year: Annotated[int, Query(ge=2000, le=2100)],
    selected_date: date | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(attendance_roles),
):
    return attendance_service.get_report(db, actor, client_id, month, year, selected_date)


@router.post("/bulk", response_model=AttendanceBulkOut, status_code=201)
def bulk_attendance(data: AttendanceBulkIn, db: Session = Depends(get_db), actor: User = Depends(attendance_roles)):
    return attendance_service.apply_bulk(db, actor, data)


@router.put("/records")
def update_attendance_record(data: AttendanceRecordUpdateIn, db: Session = Depends(get_db),
                             actor: User = Depends(attendance_roles)):
    result = attendance_service.update_record(db, actor, data)
    record = result.pop("record")
    return {**result, "record": AttendanceRecordOut.model_validate(record) if record else None}
