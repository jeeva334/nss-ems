import re
from datetime import datetime
from math import ceil
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import ACTIVE, INACTIVE, SUPERVISOR, WORKER_CATEGORIES
from app.core.employee_privacy import decrypt_value, encrypt_value, mask_last4
from app.core.errors import AppError
from app.models import Client, Employee, SupervisorAssignment, User
from app.schemas.employee import (EmployeeCreate, EmployeeDetailOut, EmployeeListItem, EmployeeUpdate,
                                  Validity, valid_aadhaar)
from app.services import audit_service
from app.services.db_guard import conflict_guard

_EMPLOYEE_CODE = re.compile(r"^NSS[0-9]{4,}$")
_MOBILE = re.compile(r"^[6-9][0-9]{9}$")
_STATUTORY = re.compile(r"^[A-Z0-9/-]{4,30}$")
_BANK_ACCOUNT = re.compile(r"^[0-9]{6,18}$")
_COMPANY_TZ = ZoneInfo("Asia/Kolkata")


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _missing_fields(db: Session, employee: Employee) -> list[str]:
    missing = []
    if employee.id is None or not employee.employee_code or not _EMPLOYEE_CODE.fullmatch(employee.employee_code):
        missing.append("Employee Code")
    if not employee.first_name or not employee.first_name.strip():
        missing.append("First Name")
    if not employee.last_name or not employee.last_name.strip():
        missing.append("Last Name")
    if employee.age is None or not 18 <= employee.age <= 100:
        missing.append("Age")
    if not employee.designation or len(employee.designation.strip()) < 2:
        missing.append("Designation")
    if employee.date_of_joining is None or employee.date_of_joining > datetime.now(_COMPANY_TZ).date():
        missing.append("Date of Joining")
    client = db.get(Client, employee.client_id) if employee.client_id is not None else None
    if client is None or not client.is_active:
        missing.append("Client")
    if (not employee.location or client is None or not client.location
            or employee.location != client.location):
        missing.append("Location")
    if employee.worker_category not in WORKER_CATEGORIES:
        missing.append("Zone Role")
    supervisor_is_valid = False
    if employee.supervisor_id is not None and employee.client_id is not None:
        supervisor_is_valid = db.scalar(
            select(User.id)
            .join(SupervisorAssignment, SupervisorAssignment.supervisor_id == User.id)
            .where(
                User.id == employee.supervisor_id,
                User.role == SUPERVISOR,
                User.status == ACTIVE,
                SupervisorAssignment.client_id == employee.client_id,
            )
        ) is not None
    if not supervisor_is_valid:
        missing.append("Supervisor")
    if not employee.mobile_number or not _MOBILE.fullmatch(employee.mobile_number):
        missing.append("Mobile Number")
    aadhaar = decrypt_value(employee.aadhaar_ciphertext)
    if employee.aadhaar_last4 is None or aadhaar is None or not valid_aadhaar(aadhaar):
        missing.append("Aadhaar Number")
    epfo = decrypt_value(employee.epfo_ciphertext)
    if employee.epfo_last4 is None or epfo is None or not _STATUTORY.fullmatch(epfo):
        missing.append("EPFO Number")
    esic = decrypt_value(employee.esic_ciphertext)
    if employee.esic_last4 is None or esic is None or not _STATUTORY.fullmatch(esic):
        missing.append("ESIC Number")
    bank_account = decrypt_value(employee.bank_account_ciphertext)
    if (employee.bank_account_last4 is None or bank_account is None
            or not _BANK_ACCOUNT.fullmatch(bank_account)):
        missing.append("Bank Account Number")
    if not employee.ifsc_code or not re.fullmatch(r"^[A-Z]{4}0[A-Z0-9]{6}$", employee.ifsc_code):
        missing.append("IFSC Code")
    return missing


def _refresh_validity(db: Session, employee: Employee) -> list[str]:
    missing = _missing_fields(db, employee)
    employee.is_valid = not missing
    return missing


def _mask(value: bytes | None, last4: str | None) -> str | None:
    return mask_last4(value, last4)


def _to_list_item(employee: Employee, client_name: str | None, supervisor_name: str | None) -> EmployeeListItem:
    return EmployeeListItem(
        id=employee.id,
        employee_code=employee.employee_code,
        full_name=employee.full_name,
        designation=employee.designation,
        client_id=employee.client_id,
        client_name=client_name,
        location=employee.location,
        worker_category=employee.worker_category,
        supervisor_name=supervisor_name,
        mobile_masked=("******" + employee.mobile_number[-4:]) if employee.mobile_number else None,
        validity="VALID" if employee.is_valid else "INVALID",
        is_valid=employee.is_valid,
        status=ACTIVE if employee.is_active else INACTIVE,
        is_active=employee.is_active,
    )


def list_employees(db: Session, q: str | None, client_id: int | None, status: str | None,
                   validity: Validity | None, page: int, page_size: int) -> dict:
    stmt = (select(Employee, Client.client_name, User.full_name)
            .outerjoin(Client, Client.id == Employee.client_id)
            .outerjoin(User, User.id == Employee.supervisor_id))
    if client_id is not None:
        stmt = stmt.where(Employee.client_id == client_id)
    if status:
        stmt = stmt.where(Employee.is_active.is_(status == ACTIVE))
    if validity:
        stmt = stmt.where(Employee.is_valid.is_(validity == "VALID"))
    if q and q.strip():
        pattern = "%" + _escape_like(q.strip()) + "%"
        stmt = stmt.where(or_(
            Employee.employee_code.ilike(pattern, escape="\\"),
            Employee.first_name.ilike(pattern, escape="\\"),
            Employee.last_name.ilike(pattern, escape="\\"),
            func.concat_ws(" ", Employee.first_name, Employee.last_name).ilike(pattern, escape="\\"),
            Client.client_name.ilike(pattern, escape="\\"),
        ))
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = db.execute(
        stmt.order_by(Employee.employee_code, Employee.id)
        .offset((page - 1) * page_size).limit(page_size)
    ).all()
    return {
        "items": [_to_list_item(employee, client_name, supervisor_name)
                  for employee, client_name, supervisor_name in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": ceil(total / page_size) if total else 0,
    }


def get_or_404(db: Session, employee_id: int, *, lock: bool = False) -> Employee:
    statement = select(Employee).where(Employee.id == employee_id)
    if lock:
        statement = statement.with_for_update()
    employee = db.scalar(statement)
    if employee is None:
        raise AppError(404, "employee_not_found", "Employee not found.")
    return employee


def _validate_assignment(db: Session, client_id: int | None, location: str | None,
                         supervisor_id: int | None, *, allow_inactive_client: bool = False,
                         allow_existing_location: bool = False, allow_stale_supervisor: bool = False) -> None:
    if client_id is None:
        if location is not None or supervisor_id is not None:
            raise AppError(422, "invalid_assignment", "Select a client before assigning a location or supervisor.")
        return

    client = db.get(Client, client_id)
    if client is None:
        raise AppError(422, "invalid_client", "Select an existing client.")
    if not client.is_active and not allow_inactive_client:
        raise AppError(422, "inactive_client", "Employees can only be assigned to active clients.")
    if location is not None:
        if client.location is None or location != client.location:
            if not allow_existing_location:
                raise AppError(422, "invalid_location", "Select a location that belongs to the selected client.")
    if supervisor_id is not None:
        valid_supervisor = db.scalar(
            select(User.id)
            .join(SupervisorAssignment, SupervisorAssignment.supervisor_id == User.id)
            .where(
                User.id == supervisor_id,
                User.role == SUPERVISOR,
                User.status == ACTIVE,
                SupervisorAssignment.client_id == client_id,
            )
        )
        if valid_supervisor is None and not allow_stale_supervisor:
            raise AppError(
                422, "invalid_supervisor",
                "Select an active Supervisor assigned to the selected client.",
            )


def supervisors_for_client(db: Session, client_id: int | None) -> list[dict]:
    if client_id is None:
        return []
    rows = db.execute(
        select(User.id, User.employee_id, User.full_name)
        .join(SupervisorAssignment, SupervisorAssignment.supervisor_id == User.id)
        .where(
            SupervisorAssignment.client_id == client_id,
            User.role == SUPERVISOR,
            User.status == ACTIVE,
        )
        .order_by(User.full_name, User.id)
    ).all()
    return [dict(row._mapping) for row in rows]


def employee_options(db: Session, client_id: int | None) -> dict:
    return {"worker_categories": list(WORKER_CATEGORIES),
            "supervisors": supervisors_for_client(db, client_id)}


def _detail_out(db: Session, employee: Employee) -> EmployeeDetailOut:
    client = db.get(Client, employee.client_id) if employee.client_id is not None else None
    supervisor = db.get(User, employee.supervisor_id) if employee.supervisor_id is not None else None
    created_by = db.get(User, employee.created_by_user_id) if employee.created_by_user_id else None
    updated_by = db.get(User, employee.updated_by_user_id) if employee.updated_by_user_id else None
    missing = _missing_fields(db, employee)
    return EmployeeDetailOut(
        id=employee.id,
        employee_code=employee.employee_code,
        first_name=employee.first_name,
        last_name=employee.last_name,
        full_name=employee.full_name,
        age=employee.age,
        designation=employee.designation,
        date_of_joining=employee.date_of_joining,
        client_id=employee.client_id,
        client_name=client.client_name if client else None,
        location=employee.location,
        worker_category=employee.worker_category,
        supervisor_id=employee.supervisor_id,
        supervisor_name=supervisor.full_name if supervisor else None,
        supervisor_employee_id=supervisor.employee_id if supervisor else None,
        mobile_number=employee.mobile_number,
        aadhaar_masked=_mask(employee.aadhaar_ciphertext, employee.aadhaar_last4),
        epfo_masked=_mask(employee.epfo_ciphertext, employee.epfo_last4),
        esic_masked=_mask(employee.esic_ciphertext, employee.esic_last4),
        bank_account_masked=_mask(employee.bank_account_ciphertext, employee.bank_account_last4),
        ifsc_code=employee.ifsc_code,
        validity="VALID" if employee.is_valid else "INVALID",
        is_valid=employee.is_valid,
        missing_fields=missing,
        status=ACTIVE if employee.is_active else INACTIVE,
        is_active=employee.is_active,
        created_at=employee.created_at,
        updated_at=employee.updated_at,
        created_by=created_by.full_name if created_by else None,
        updated_by=updated_by.full_name if updated_by else None,
    )


def get_employee_detail(db: Session, employee_id: int) -> EmployeeDetailOut:
    return _detail_out(db, get_or_404(db, employee_id))


def _store_private_fields(employee: Employee, values: dict) -> set[str]:
    changed = set()
    encrypted_fields = {
        "aadhaar_number": ("aadhaar_ciphertext", "aadhaar_last4"),
        "epfo_number": ("epfo_ciphertext", "epfo_last4"),
        "esic_number": ("esic_ciphertext", "esic_last4"),
        "bank_account_number": ("bank_account_ciphertext", "bank_account_last4"),
    }
    for field, (cipher_field, last4_field) in encrypted_fields.items():
        if field not in values:
            continue
        value = values.pop(field)
        setattr(employee, cipher_field, encrypt_value(value) if value is not None else None)
        normalized = re.sub(r"[^A-Z0-9]", "", value.upper()) if value is not None else None
        setattr(employee, last4_field, normalized[-4:] if normalized is not None else None)
        changed.add(field)
    return changed


def create_employee(db: Session, data: EmployeeCreate, actor: User) -> EmployeeDetailOut:
    _validate_assignment(db, data.client_id, data.location, data.supervisor_id)
    values = data.model_dump()
    employee = Employee(
        first_name=values.pop("first_name"),
        last_name=values.pop("last_name"),
        age=values.pop("age"),
        designation=values.pop("designation"),
        date_of_joining=values.pop("date_of_joining"),
        client_id=values.pop("client_id"),
        location=values.pop("location"),
        worker_category=values.pop("worker_category"),
        supervisor_id=values.pop("supervisor_id"),
        mobile_number=values.pop("mobile_number"),
        ifsc_code=values.pop("ifsc_code"),
        is_active=values.pop("is_active"),
        created_by_user_id=actor.id,
        updated_by_user_id=actor.id,
    )
    private_fields = _store_private_fields(employee, values)
    try:
        db.add(employee)
        db.flush()
        _refresh_validity(db, employee)  # identity and code are assigned by PostgreSQL before validity is evaluated
        audit_service.record(
            db, "employee.create", actor.id, "employee", employee.id,
            {"fields": sorted(set(data.model_fields_set) - {"aadhaar_number", "epfo_number", "esic_number",
                                                            "bank_account_number"})},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "employee_conflict", "The employee could not be saved because the record conflicts with existing data.") from None
    return _detail_out(db, employee)


def update_employee(db: Session, employee_id: int, data: EmployeeUpdate, actor: User) -> EmployeeDetailOut:
    with conflict_guard(db):
        employee = get_or_404(db, employee_id, lock=True)
        changes = data.model_dump(exclude_unset=True)
        original_assignment = (employee.client_id, employee.location, employee.worker_category, employee.supervisor_id)
        original_status = employee.is_active
        original_validity = employee.is_valid
        sensitive_fields = _store_private_fields(employee, changes)
        for field, value in changes.items():
            if field == "is_active":
                if value is not None:
                    employee.is_active = value
            else:
                setattr(employee, field, value)

        new_assignment = (employee.client_id, employee.location, employee.worker_category, employee.supervisor_id)
        if new_assignment != original_assignment:
            _validate_assignment(
                db, employee.client_id, employee.location, employee.supervisor_id,
                allow_inactive_client=employee.client_id == original_assignment[0],
                allow_existing_location=employee.client_id == original_assignment[0] and employee.location == original_assignment[1],
                allow_stale_supervisor=employee.supervisor_id == original_assignment[3],
            )
        _refresh_validity(db, employee)
        employee.updated_by_user_id = actor.id
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            raise AppError(409, "employee_conflict", "The employee update conflicts with existing data.") from None

        fields = sorted(set(data.model_fields_set) - {"aadhaar_number", "epfo_number", "esic_number",
                                                      "bank_account_number"})
        if sensitive_fields:
            fields.extend(sorted(sensitive_fields))
        audit_service.record(db, "employee.update", actor.id, "employee", employee.id, {"fields": fields})
        if (employee.client_id, employee.location, employee.worker_category, employee.supervisor_id) != original_assignment:
            assignment_fields = [
                field for field, old, new in zip(
                    ("client_id", "location", "worker_category", "supervisor_id"),
                    original_assignment,
                    (employee.client_id, employee.location, employee.worker_category, employee.supervisor_id),
                ) if old != new
            ]
            audit_service.record(
                db, "employee.assignment_change", actor.id, "employee", employee.id,
                {"from_client_id": original_assignment[0], "to_client_id": employee.client_id,
                 "from_supervisor_id": original_assignment[3], "to_supervisor_id": employee.supervisor_id,
                 "fields": assignment_fields},
            )
        if employee.is_active != original_status:
            audit_service.record(db, "employee.status_change", actor.id, "employee", employee.id,
                                 {"to": ACTIVE if employee.is_active else INACTIVE})
        if employee.is_valid != original_validity:
            audit_service.record(db, "employee.validity_change", actor.id, "employee", employee.id,
                                 {"to": "VALID" if employee.is_valid else "INVALID"})
        db.commit()
    return _detail_out(db, employee)
