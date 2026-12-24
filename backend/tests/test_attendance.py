from datetime import date

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as OrmSession
from starlette.testclient import TestClient

from app.core.constants import ACTIVE
from app.db.session import SessionLocal
from app.main import app
from app.models import AttendanceRecord, AuditLog, Client, Employee, SupervisorAssignment, User
from app.services.attendance_service import company_today


def _client(db, name="Attendance Client", manager=None, active=True):
    record = Client(client_name=name, manager_id=manager.id if manager else None, is_active=active)
    db.add(record)
    db.commit()
    return record


def _employee(db, client, number, *, supervisor=None, active=True, joining=None):
    record = Employee(
        employee_code=f"NSS{9000 + number:04d}",
        first_name=f"Worker{number}",
        last_name="Example",
        client_id=client.id,
        supervisor_id=supervisor.id if supervisor else None,
        worker_category="Skilled",
        date_of_joining=joining or date(2020, 1, 1),
        is_active=active,
    )
    db.add(record)
    db.commit()
    return record


def _login_as(user):
    client = TestClient(app)
    response = client.post("/api/v1/auth/login", json={"identifier": user.email, "password": "CorrectHorse42Battery"})
    assert response.status_code == 200
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return client


def _report(client, client_id, on=None, month=None, year=None):
    on = on or company_today()
    return client.get("/api/v1/attendance", params={
        "client_id": client_id,
        "month": month or on.month,
        "year": year or on.year,
        "selected_date": on.isoformat(),
    })


def _bulk_body(report, client_id, *, status="P", scope="all_eligible_employees", employee_ids=None):
    return {
        "client_id": client_id,
        "attendance_date": report["selected_date"],
        "status": status,
        "scope": scope,
        "expected_snapshot": report["snapshot_token"],
        **({"employee_ids": employee_ids} if employee_ids is not None else {}),
    }


def test_attendance_requires_authentication_and_lists_only_authorized_clients(client, db, make_user):
    assert client.get("/api/v1/attendance/clients").status_code == 401

    manager = make_user("MANAGER")
    other_manager = make_user("MANAGER")
    owned = _client(db, "Owned Client", manager)
    _client(db, "Other Client", other_manager)
    manager_client = _login_as(manager)

    response = manager_client.get("/api/v1/attendance/clients")
    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [owned.id]
    assert _report(manager_client, owned.id).status_code == 200
    assert _report(manager_client, owned.id + 1).status_code == 403


def test_supervisor_sees_only_mapped_client_and_assigned_employees(db, make_user):
    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")
    other_supervisor = make_user("SUPERVISOR")
    client = _client(db, "Supervisor Client", manager)
    db.add_all([
        SupervisorAssignment(supervisor_id=supervisor.id, manager_id=manager.id, client_id=client.id),
        SupervisorAssignment(supervisor_id=other_supervisor.id, manager_id=manager.id, client_id=client.id),
    ])
    db.commit()
    assigned = _employee(db, client, 1, supervisor=supervisor)
    _employee(db, client, 2, supervisor=other_supervisor)
    supervisor_client = _login_as(supervisor)

    clients = supervisor_client.get("/api/v1/attendance/clients").json()
    report = _report(supervisor_client, client.id).json()
    assert [item["id"] for item in clients] == [client.id]
    assert [item["id"] for item in report["employees"]] == [assigned.id]
    assert supervisor_client.post("/api/v1/attendance/bulk", json=_bulk_body(report, client.id)).status_code == 201


def test_admin_bulk_marks_all_eligible_employee_records_and_refreshes_daily_monthly_totals(admin_client, db, make_user):
    client = _client(db)
    _employee(db, client, 1)
    _employee(db, client, 2)
    _employee(db, client, 3, active=False)
    report = _report(admin_client, client.id).json()

    assert report["daily_summary"]["total_employees"] == 2
    response = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(report, client.id))

    assert response.status_code == 201
    assert response.json() == {"created": 2, "updated": 0, "cleared": 0, "skipped": 0, "affected": 2, "overwritten": 0}
    refreshed = _report(admin_client, client.id).json()
    assert refreshed["daily_summary"]["present"] == 2
    assert refreshed["daily_summary"]["not_marked"] == 0
    assert refreshed["monthly_summary"]["present"] == 2
    assert db.scalar(select(AttendanceRecord).where(AttendanceRecord.client_id == client.id)) is not None
    audit = db.scalar(select(AuditLog).where(AuditLog.action == "attendance.bulk_apply"))
    assert audit.meta["affected"] == 2 and audit.meta["status"] == "P"


def test_bulk_overwrites_only_after_fresh_snapshot_and_never_duplicates_rows(admin_client, db):
    client = _client(db)
    employee = _employee(db, client, 1)
    original = _report(admin_client, client.id).json()
    first = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(original, client.id))
    assert first.status_code == 201 and first.json()["created"] == 1

    stale = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(original, client.id, status="A"))
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "attendance_changed"

    current = _report(admin_client, client.id).json()
    overwrite = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(current, client.id, status="A"))
    assert overwrite.status_code == 201
    assert overwrite.json()["updated"] == 1 and overwrite.json()["overwritten"] == 1
    rows = db.scalars(select(AttendanceRecord).where(AttendanceRecord.employee_id == employee.id)).all()
    assert len(rows) == 1 and rows[0].status == "A"


def test_selected_employee_bulk_action_updates_only_selected_rows(admin_client, db):
    client = _client(db)
    first = _employee(db, client, 1)
    second = _employee(db, client, 2)
    report = _report(admin_client, client.id).json()
    response = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(
        report, client.id, scope="selected_employees", employee_ids=[first.id], status="WO"))

    assert response.status_code == 201
    assert response.json()["created"] == 1 and response.json()["skipped"] == 1
    assert db.scalar(select(AttendanceRecord).where(AttendanceRecord.employee_id == first.id)).status == "WO"
    assert db.scalar(select(AttendanceRecord).where(AttendanceRecord.employee_id == second.id)) is None


def test_bulk_can_clear_existing_attendance_and_not_marked_is_not_absent(admin_client, db):
    client = _client(db)
    _employee(db, client, 1)
    first = _report(admin_client, client.id).json()
    assert admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(first, client.id, status="L")).status_code == 201
    updated = _report(admin_client, client.id).json()
    cleared = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(updated, client.id, status=None))

    assert cleared.status_code == 201
    assert cleared.json()["cleared"] == 1 and cleared.json()["overwritten"] == 1
    summary = _report(admin_client, client.id).json()["daily_summary"]
    assert summary["not_marked"] == 1 and summary["absent"] == 0 and summary["leave"] == 0


def test_single_cell_update_saves_hours_and_uses_conflict_snapshot(admin_client, db):
    client = _client(db)
    employee = _employee(db, client, 1)
    report = _report(admin_client, client.id).json()
    body = {
        "client_id": client.id,
        "employee_id": employee.id,
        "attendance_date": report["selected_date"],
        "status": "P",
        "duty_hours": 8,
        "overtime_hours": 1.5,
        "expected_snapshot": report["snapshot_token"],
    }
    response = admin_client.put("/api/v1/attendance/records", json=body)
    assert response.status_code == 200
    assert response.json()["record"]["status"] == "P"
    assert float(response.json()["record"]["duty_hours"]) == 8
    assert float(response.json()["record"]["overtime_hours"]) == 1.5

    stale = admin_client.put("/api/v1/attendance/records", json={**body, "status": "A"})
    assert stale.status_code == 409


def test_daily_and_monthly_summary_use_employee_days_and_leap_year_month_length(admin_client, db):
    client = _client(db)
    _employee(db, client, 1, joining=date(2026, 10, 2))
    _employee(db, client, 2, joining=date(2026, 10, 2))
    today = company_today()
    if today.year == 2026 and today.month == 10 and today.day >= 2:
        report = _report(admin_client, client.id, on=today).json()
        assert report["daily_summary"]["total_employees"] == 2
        assert report["monthly_summary"]["total_employee_days"] == 2 * (today.day - 1)

    leap = _report(admin_client, client.id, on=date(2024, 2, 29), month=2, year=2024).json()
    assert leap["days_in_month"] == 29
    assert len(leap["snapshot_tokens"]) == 29


def test_future_attendance_is_rejected_and_employee_from_other_client_cannot_be_marked(admin_client, db):
    client = _client(db)
    other_client = _client(db, "Other Client")
    employee = _employee(db, other_client, 1)
    today = company_today()
    future = date(today.year + 1, 1, 1)
    report = _report(admin_client, client.id, on=future, month=future.month, year=future.year).json()
    body = _bulk_body(report, client.id, status="P")
    assert admin_client.post("/api/v1/attendance/bulk", json=body).status_code == 422

    selected = _report(admin_client, client.id).json()
    response = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(
        selected, client.id, scope="selected_employees", employee_ids=[employee.id]))
    assert response.status_code == 409
    assert db.scalar(select(AttendanceRecord).where(AttendanceRecord.employee_id == employee.id)) is None


def test_database_unique_constraint_prevents_duplicate_employee_client_date(db):
    client = _client(db)
    employee = _employee(db, client, 1)
    row = AttendanceRecord(employee_id=employee.id, client_id=client.id, attendance_date=company_today(), status="P")
    db.add(row)
    db.commit()
    db.add(AttendanceRecord(employee_id=employee.id, client_id=client.id,
                            attendance_date=company_today(), status="A"))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_bulk_transaction_rolls_back_records_and_audit_on_commit_failure(admin_client, db, monkeypatch):
    client = _client(db)
    _employee(db, client, 1)
    report = _report(admin_client, client.id).json()
    original_commit = OrmSession.commit
    fail_next = {"enabled": True}

    def fail_commit_once(session):
        if fail_next["enabled"]:
            fail_next["enabled"] = False
            raise IntegrityError("forced attendance commit failure", {}, RuntimeError("forced"))
        return original_commit(session)

    monkeypatch.setattr(OrmSession, "commit", fail_commit_once)
    response = admin_client.post("/api/v1/attendance/bulk", json=_bulk_body(report, client.id))

    assert response.status_code == 409
    assert db.scalars(select(AttendanceRecord)).all() == []
    assert db.scalars(select(AuditLog).where(AuditLog.action == "attendance.bulk_apply")).all() == []
