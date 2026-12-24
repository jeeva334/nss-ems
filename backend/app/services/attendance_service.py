import calendar
import hashlib
import hmac
from collections import Counter
from datetime import date, datetime, time, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import ADMIN, MANAGER, SUPERVISOR
from app.core.errors import AppError
from app.models import AttendanceRecord, Client, Employee, SupervisorAssignment, User
from app.schemas.attendance import AttendanceBulkIn, AttendanceRecordUpdateIn
from app.services import audit_service, client_service
from app.services.db_guard import conflict_guard

COMPANY_TZ = ZoneInfo("Asia/Kolkata")
STATUS_KEYS = {"P": "present", "A": "absent", "WO": "weekly_off", "L": "leave", "H": "holiday"}


def company_today() -> date:
    return datetime.now(COMPANY_TZ).date()


def list_clients(db: Session, actor: User) -> list[dict]:
    stmt = select(Client)
    if actor.role == MANAGER:
        stmt = stmt.where(Client.manager_id == actor.id)
    elif actor.role == SUPERVISOR:
        stmt = stmt.join(SupervisorAssignment, SupervisorAssignment.client_id == Client.id).where(
            SupervisorAssignment.supervisor_id == actor.id)
    elif actor.role != ADMIN:
        raise AppError(403, "forbidden", "You do not have permission to view attendance.")
    return [{"id": client.id, "client_name": client.client_name, "is_active": client.is_active}
            for client in db.scalars(stmt.order_by(Client.client_name, Client.id)).all()]


def _client(db: Session, client_id: int, actor: User, *, lock: bool = False) -> Client:
    client = client_service.get_or_404(db, client_id, "update" if lock else None)
    client_service.assert_can_view(db, actor, client)
    return client


def _employees_for_client(db: Session, client_id: int, actor: User, *, lock: bool = False) -> list[Employee]:
    stmt = select(Employee).where(Employee.client_id == client_id)
    if actor.role == SUPERVISOR:
        stmt = stmt.where(Employee.supervisor_id == actor.id)
    stmt = stmt.order_by(Employee.employee_code, Employee.id)
    if lock:
        stmt = stmt.with_for_update(of=Employee)
    return db.scalars(stmt).all()


def _eligible(employees: list[Employee], attendance_date: date) -> list[Employee]:
    return [employee for employee in employees if employee.is_active
            and (employee.date_of_joining is None or employee.date_of_joining <= attendance_date)]


def _records_for_date(db: Session, client_id: int, attendance_date: date,
                      employees: list[Employee], *, lock: bool = False) -> list[AttendanceRecord]:
    employee_ids = [employee.id for employee in employees]
    if not employee_ids:
        return []
    stmt = (select(AttendanceRecord)
            .where(AttendanceRecord.client_id == client_id,
                   AttendanceRecord.attendance_date == attendance_date,
                   AttendanceRecord.employee_id.in_(employee_ids))
            .order_by(AttendanceRecord.employee_id))
    if lock:
        stmt = stmt.with_for_update()
    return db.scalars(stmt).all()


def _snapshot(eligible: list[Employee], records: list[AttendanceRecord]) -> str:
    versions = {record.employee_id: record for record in records}
    parts = ["employees=" + ",".join(str(employee.id) for employee in eligible)]
    for employee_id, record in sorted(versions.items()):
        updated = record.updated_at.isoformat() if record.updated_at else ""
        parts.append(f"record={employee_id}:{record.id}:{record.status}:{updated}")
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def _assert_snapshot(expected: str, eligible: list[Employee], records: list[AttendanceRecord]) -> None:
    current = _snapshot(eligible, records)
    if not hmac.compare_digest(current, expected):
        raise AppError(409, "attendance_changed", "Attendance changed after this page loaded. Refresh and review the latest records.")


def _counts(records: list[AttendanceRecord], total: int, *, include_not_marked: bool) -> dict:
    counter = Counter(record.status for record in records)
    marked = sum(counter.values())
    return {
        "total_employees": total,
        "present": counter["P"],
        "absent": counter["A"],
        "weekly_off": counter["WO"],
        "leave": counter["L"],
        "holiday": counter["H"],
        "not_marked": max(total - marked, 0) if include_not_marked else 0,
    }


def get_report(db: Session, actor: User, client_id: int, month: int, year: int,
               selected_date: date | None = None) -> dict:
    selected_date = selected_date or company_today()
    client = _client(db, client_id, actor)
    today = company_today()
    employees = _employees_for_client(db, client.id, actor)
    eligible_selected = _eligible(employees, selected_date)
    selected_records = _records_for_date(db, client.id, selected_date, eligible_selected)
    snapshot_token = _snapshot(eligible_selected, selected_records)

    month_start = date(year, month, 1)
    days_in_month = calendar.monthrange(year, month)[1]
    month_end = date(year, month, days_in_month)
    employee_ids = [employee.id for employee in employees]
    month_records = []
    if employee_ids:
        month_records = db.scalars(
            select(AttendanceRecord).where(
                AttendanceRecord.client_id == client.id,
                AttendanceRecord.employee_id.in_(employee_ids),
                AttendanceRecord.attendance_date >= month_start,
                AttendanceRecord.attendance_date <= month_end,
            ).order_by(AttendanceRecord.employee_id, AttendanceRecord.attendance_date)
        ).all()

    snapshot_tokens = {}
    for day_number in range(1, days_in_month + 1):
        attendance_day = date(year, month, day_number)
        day_eligible = _eligible(employees, attendance_day)
        day_ids = {employee.id for employee in day_eligible}
        day_records = [record for record in month_records
                       if record.attendance_date == attendance_day and record.employee_id in day_ids]
        snapshot_tokens[attendance_day.isoformat()] = _snapshot(day_eligible, day_records)
    snapshot_tokens[selected_date.isoformat()] = snapshot_token

    daily = _counts(selected_records, len(eligible_selected), include_not_marked=selected_date <= today)
    current_active_ids = {employee.id for employee in employees if employee.is_active}
    period_end = min(month_end, today)
    joins = {employee.id: employee.date_of_joining for employee in employees}
    monthly_records = [record for record in month_records
                       if record.employee_id in current_active_ids
                       and record.attendance_date <= today
                       and (joins.get(record.employee_id) is None
                            or joins[record.employee_id] <= record.attendance_date)]
    expected_days = 0
    for employee in employees:
        if not employee.is_active:
            continue
        first_day = max(month_start, joins[employee.id]) if joins[employee.id] else month_start
        if first_day <= period_end:
            expected_days += (period_end - first_day).days + 1
    monthly_counts = _counts(monthly_records, expected_days, include_not_marked=True)
    monthly = {
        "total_employee_days": expected_days,
        "present": monthly_counts["present"],
        "absent": monthly_counts["absent"],
        "weekly_off": monthly_counts["weekly_off"],
        "leave": monthly_counts["leave"],
        "holiday": monthly_counts["holiday"],
        "not_marked": monthly_counts["not_marked"],
    }
    employees_out = [{
        "id": employee.id,
        "employee_code": employee.employee_code,
        "full_name": employee.full_name or "Unnamed employee",
        "worker_category": employee.worker_category,
        "is_active": employee.is_active,
        "date_of_joining": employee.date_of_joining,
        "eligible_on_selected_date": (employee.is_active
                                      and (employee.date_of_joining is None
                                           or employee.date_of_joining <= selected_date)
                                      and selected_date <= today),
    } for employee in employees]
    return {
        "client_id": client.id,
        "client_name": client.client_name,
        "month": month,
        "year": year,
        "days_in_month": days_in_month,
        "selected_date": selected_date,
        "today": today,
        "timezone": "Asia/Kolkata",
        "employees": employees_out,
        "records": month_records,
        "daily_summary": daily,
        "monthly_summary": monthly,
        "snapshot_token": snapshot_token,
        "snapshot_tokens": snapshot_tokens,
    }


def _existing_status_counts(records: list[AttendanceRecord]) -> dict[str, int]:
    counts = Counter(record.status for record in records)
    return {status: counts[status] for status in ("P", "A", "WO", "L", "H") if counts[status]}


def _check_date(attendance_date: date) -> None:
    if attendance_date > company_today():
        raise AppError(422, "future_attendance", "Attendance cannot be marked for a future date.")


def apply_bulk(db: Session, actor: User, data: AttendanceBulkIn) -> dict:
    with conflict_guard(db):
        client = _client(db, data.client_id, actor, lock=True)
        if not client.is_active:
            raise AppError(409, "client_inactive", "Attendance cannot be changed for an inactive client.")
        _check_date(data.attendance_date)
        employees = _employees_for_client(db, client.id, actor, lock=True)
        eligible = _eligible(employees, data.attendance_date)
        eligible_by_id = {employee.id: employee for employee in eligible}
        all_existing = _records_for_date(db, client.id, data.attendance_date, eligible, lock=True)
        _assert_snapshot(data.expected_snapshot, eligible, all_existing)
        if data.scope == "selected_employees":
            targets = [eligible_by_id[employee_id] for employee_id in data.employee_ids or []
                       if employee_id in eligible_by_id]
            if len(targets) != len(data.employee_ids or []):
                raise AppError(409, "selection_changed", "One or more selected employees are no longer eligible. Refresh and try again.")
        else:
            targets = eligible
        if not targets:
            raise AppError(409, "no_eligible_employees", "There are no eligible employees for this client and date.")

        target_ids = {employee.id for employee in targets}
        existing_by_id = {record.employee_id: record for record in all_existing if record.employee_id in target_ids}
        old_status_counts = _existing_status_counts(list(existing_by_id.values()))
        created = updated = cleared = 0
        now = datetime.now(timezone.utc)
        if data.status is None:
            for record in existing_by_id.values():
                db.delete(record)
                cleared += 1
        else:
            for employee in targets:
                record = existing_by_id.get(employee.id)
                if record is None:
                    db.add(AttendanceRecord(
                        employee_id=employee.id,
                        client_id=client.id,
                        attendance_date=data.attendance_date,
                        status=data.status,
                        created_by_user_id=actor.id,
                        updated_by_user_id=actor.id,
                    ))
                    created += 1
                else:
                    record.status = data.status
                    record.updated_by_user_id = actor.id
                    record.updated_at = now
                    updated += 1
        affected = created + updated + cleared
        skipped = len(eligible) - len(targets) + (len(targets) - affected if data.status is None else 0)
        if affected:
            audit_service.record(db, "attendance.bulk_apply", actor.id, "client", client.id, {
                "client_id": client.id,
                "attendance_date": data.attendance_date.isoformat(),
                "status": data.status or "CLEARED",
                "scope": data.scope,
                "created": created,
                "updated": updated,
                "cleared": cleared,
                "affected": affected,
                "skipped": skipped,
                "previous_status_counts": old_status_counts,
            })
        db.commit()
        return {"created": created, "updated": updated, "cleared": cleared,
                "skipped": skipped, "affected": affected, "overwritten": len(existing_by_id)}


def update_record(db: Session, actor: User, data: AttendanceRecordUpdateIn) -> dict:
    with conflict_guard(db):
        client = _client(db, data.client_id, actor, lock=True)
        if not client.is_active:
            raise AppError(409, "client_inactive", "Attendance cannot be changed for an inactive client.")
        _check_date(data.attendance_date)
        employees = _employees_for_client(db, client.id, actor, lock=True)
        eligible = _eligible(employees, data.attendance_date)
        target = next((employee for employee in eligible if employee.id == data.employee_id), None)
        if target is None:
            raise AppError(409, "employee_not_eligible", "This employee is not eligible for attendance on that date.")
        existing_for_date = _records_for_date(db, client.id, data.attendance_date, eligible, lock=True)
        _assert_snapshot(data.expected_snapshot, eligible, existing_for_date)
        record = next((row for row in existing_for_date if row.employee_id == target.id), None)
        old_status = record.status if record else None
        if data.status is None:
            if ((data.duty_hours is not None and data.duty_hours != 0)
                    or (data.overtime_hours is not None and data.overtime_hours != 0)):
                raise AppError(422, "hours_without_attendance", "Mark an attendance status before entering hours.")
            if record is not None:
                db.delete(record)
                db.flush()
                audit_service.record(db, "attendance.update", actor.id, "employee", target.id, {
                    "client_id": client.id, "attendance_date": data.attendance_date.isoformat(),
                    "from": old_status, "to": "CLEARED",
                })
                db.commit()
                return {"created": 0, "updated": 0, "cleared": 1, "record": None}
            db.commit()
            return {"created": 0, "updated": 0, "cleared": 0, "record": None}

        now = datetime.now(timezone.utc)
        if record is None:
            record = AttendanceRecord(
                employee_id=target.id,
                client_id=client.id,
                attendance_date=data.attendance_date,
                status=data.status,
                duty_hours=data.duty_hours if data.duty_hours is not None else Decimal("0"),
                overtime_hours=data.overtime_hours if data.overtime_hours is not None else Decimal("0"),
                created_by_user_id=actor.id,
                updated_by_user_id=actor.id,
            )
            db.add(record)
            created, updated = 1, 0
        else:
            record.status = data.status
            if data.duty_hours is not None:
                record.duty_hours = data.duty_hours
            if data.overtime_hours is not None:
                record.overtime_hours = data.overtime_hours
            record.updated_by_user_id = actor.id
            record.updated_at = now
            created, updated = 0, 1
        db.flush()
        audit_service.record(db, "attendance.update", actor.id, "employee", target.id, {
            "client_id": client.id, "attendance_date": data.attendance_date.isoformat(),
            "from": old_status, "to": data.status,
        })
        db.commit()
        return {"created": created, "updated": updated, "cleared": 0, "record": record}
