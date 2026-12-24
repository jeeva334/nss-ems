from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as OrmSession

from app.db.session import SessionLocal
from app.main import app
from app.models import AuditLog, Client, Employee, SupervisorAssignment, User

AADHAAR = "234567800004"  # synthetic checksum-valid test value


def payload(**overrides):
    data = {
        "first_name": "Asha",
        "last_name": "Rao",
        "age": 32,
        "designation": "Security Guard",
        "date_of_joining": date.today().isoformat(),
        "mobile_number": "9876543210",
        "aadhaar_number": AADHAAR,
        "is_active": True,
    }
    data.update(overrides)
    return data


def create_employee(client, **overrides):
    return client.post("/api/v1/employees", json=payload(**overrides))


def complete_employee_fields(admin_client, db, make_user):
    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")
    client = Client(client_name="Complete Co", location="Chennai", manager_id=manager.id, is_active=True)
    db.add(client)
    db.commit()
    db.add(SupervisorAssignment(supervisor_id=supervisor.id, manager_id=manager.id,
                                client_id=client.id, created_by_user_id=admin_client.admin.id))
    db.commit()
    return {
        "client_id": client.id,
        "location": client.location,
        "worker_category": "Skilled",
        "supervisor_id": supervisor.id,
        "epfo_number": "HR/12345/0001",
        "esic_number": "12-3456789-01",
        "bank_account_number": "000012345678",
        "ifsc_code": "SBIN0001234",
    }


def test_admin_can_create_unassigned_employee_and_server_generates_code(admin_client):
    response = create_employee(admin_client)

    assert response.status_code == 201
    body = response.json()
    assert body["employee_code"] == "NSS0001"
    assert body["client_id"] is None and body["location"] is None and body["supervisor_id"] is None
    assert body["validity"] == "INVALID" and body["is_valid"] is False
    assert {"Client", "Location", "Zone Role", "Supervisor"}.issubset(body["missing_fields"])
    assert body["status"] == "ACTIVE" and body["is_active"] is True
    assert body["aadhaar_masked"] == "******0004"
    assert "aadhaar_number" not in body and AADHAAR not in response.text


def test_employee_creation_requires_first_and_last_name(admin_client, db):
    response = admin_client.post("/api/v1/employees", json={})

    assert response.status_code == 422
    assert db.scalars(select(Employee.id)).all() == []


def test_empty_values_normalize_to_null_and_active_checkbox_controls_status(admin_client):
    empty_fields = {
        "first_name": "Asha", "last_name": "Rao", "age": "", "designation": "",
        "date_of_joining": "", "client_id": "", "location": "", "worker_category": "",
        "supervisor_id": "", "mobile_number": "", "aadhaar_number": "", "epfo_number": "",
        "esic_number": "", "bank_account_number": "", "ifsc_code": "", "is_active": False,
    }
    response = admin_client.post("/api/v1/employees", json=empty_fields)

    assert response.status_code == 201
    body = response.json()
    assert body["validity"] == "INVALID" and body["is_valid"] is False
    assert body["status"] == "INACTIVE" and body["is_active"] is False
    assert body["first_name"] == "Asha" and body["last_name"] == "Rao" and body["age"] is None
    assert body["date_of_joining"] is None and body["client_id"] is None and body["supervisor_id"] is None
    assert body["mobile_number"] is None and body["aadhaar_masked"] is None


def test_employee_with_only_required_names_can_be_saved_as_invalid(admin_client):
    response = admin_client.post(
        "/api/v1/employees", json={"first_name": "Asha", "last_name": "Rao"},
    )

    assert response.status_code == 201
    assert response.json()["first_name"] == "Asha"
    assert response.json()["employee_code"].startswith("NSS")
    assert response.json()["validity"] == "INVALID"


@pytest.mark.parametrize(("missing_field", "expected_label"), [
    ("age", "Age"),
    ("designation", "Designation"), ("date_of_joining", "Date of Joining"),
    ("client_id", "Client"), ("location", "Location"), ("worker_category", "Zone Role"),
    ("supervisor_id", "Supervisor"), ("mobile_number", "Mobile Number"),
    ("aadhaar_number", "Aadhaar Number"), ("epfo_number", "EPFO Number"),
    ("esic_number", "ESIC Number"), ("bank_account_number", "Bank Account Number"),
    ("ifsc_code", "IFSC Code"),
])
def test_each_required_validity_field_is_reported_when_missing(
    admin_client, db, make_user, missing_field, expected_label,
):
    data = payload(**complete_employee_fields(admin_client, db, make_user))
    data[missing_field] = None
    if missing_field == "client_id":
        # The existing assignment validator rejects location/supervisor without a client.
        data["location"] = None
        data["supervisor_id"] = None

    response = admin_client.post("/api/v1/employees", json=data)

    assert response.status_code == 201
    assert response.json()["validity"] == "INVALID"
    assert expected_label in response.json()["missing_fields"]


@pytest.mark.parametrize("names", [
    {},
    {"first_name": "Asha"},
    {"last_name": "Rao"},
    {"first_name": "   ", "last_name": "Rao"},
    {"first_name": "Asha", "last_name": "   "},
])
def test_employee_creation_rejects_missing_or_blank_names(admin_client, names):
    response = admin_client.post("/api/v1/employees", json=names)

    assert response.status_code == 422


def test_all_validity_fields_produce_valid_employee_and_inactive_remains_valid(
    admin_client, db, make_user,
):
    response = create_employee(admin_client, **complete_employee_fields(admin_client, db, make_user))

    assert response.status_code == 201
    body = response.json()
    assert body["validity"] == "VALID" and body["is_valid"] is True
    assert body["missing_fields"] == []
    inactive = admin_client.patch(f"/api/v1/employees/{body['id']}", json={"is_active": False})
    assert inactive.status_code == 200
    assert inactive.json()["validity"] == "VALID" and inactive.json()["is_valid"] is True
    assert inactive.json()["status"] == "INACTIVE" and inactive.json()["is_active"] is False


def test_failed_employee_transaction_does_not_create_a_valid_row(
    admin_client, db, make_user, monkeypatch,
):
    fields = complete_employee_fields(admin_client, db, make_user)

    def fail_commit(_session):
        raise IntegrityError("forced test commit failure", {}, RuntimeError("test failure"))

    monkeypatch.setattr(OrmSession, "commit", fail_commit)
    response = create_employee(admin_client, **fields)

    assert response.status_code == 409
    assert db.scalars(select(Employee.id)).all() == []


def test_employee_pii_is_encrypted_at_rest_and_only_masked_in_responses(admin_client, db):
    response = create_employee(
        admin_client,
        bank_account_number="000012345678",
        ifsc_code="sbin0001234",
        epfo_number="HR/12345/0001",
        esic_number="12-3456789-01",
    )

    assert response.status_code == 201
    body = response.json()
    assert body["bank_account_masked"] == "******5678"
    assert body["epfo_masked"] == "******0001"
    assert body["esic_masked"] == "******8901"
    assert body["ifsc_code"] == "SBIN0001234"
    assert "000012345678" not in response.text
    assert AADHAAR not in response.text

    record = db.scalar(select(Employee).where(Employee.id == body["id"]))
    assert record.aadhaar_ciphertext and AADHAAR.encode() not in record.aadhaar_ciphertext
    assert record.bank_account_ciphertext and b"000012345678" not in record.bank_account_ciphertext
    assert record.epfo_ciphertext and b"HR/12345/0001" not in record.epfo_ciphertext
    assert record.esic_ciphertext and b"12-3456789-01" not in record.esic_ciphertext


def test_invalid_supplied_values_are_rejected_without_requiring_other_fields(admin_client):
    assert create_employee(admin_client, first_name="   ").status_code == 422
    assert create_employee(admin_client, age=17).status_code == 422
    assert create_employee(admin_client, age=18.5).status_code == 422
    assert create_employee(admin_client, designation="A").status_code == 422
    assert create_employee(admin_client, date_of_joining="2999-01-01").status_code == 422
    assert create_employee(admin_client, mobile_number="1234567890").status_code == 422
    assert create_employee(admin_client, aadhaar_number="234567800005").status_code == 422
    assert create_employee(admin_client, bank_account_number="12345").status_code == 422
    assert create_employee(admin_client, ifsc_code="BAD").status_code == 422
    assert create_employee(admin_client, bank_account_number="12345678").status_code == 201
    assert create_employee(admin_client, ifsc_code="SBIN0001234").status_code == 201


def test_assignment_can_be_omitted_but_invalid_relationships_are_rejected(admin_client, db, make_user):
    unassigned = create_employee(admin_client)
    assert unassigned.status_code == 201
    assert unassigned.json()["validity"] == "INVALID"
    assert {"Client", "Location", "Zone Role", "Supervisor"}.issubset(unassigned.json()["missing_fields"])

    no_client = create_employee(admin_client, location="Mumbai")
    assert no_client.status_code == 422

    client_record = Client(client_name="Acme", location="Mumbai", is_active=True)
    db.add(client_record)
    db.commit()

    invalid_location = create_employee(admin_client, client_id=client_record.id, location="Delhi")
    assert invalid_location.status_code == 422

    inactive_client = Client(client_name="Inactive Co", location="Chennai", is_active=False)
    db.add(inactive_client)
    db.commit()
    inactive_assignment = create_employee(admin_client, client_id=inactive_client.id)
    assert inactive_assignment.status_code == 422

    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")
    assigned_client = Client(client_name="Assigned Co", location="Pune", manager_id=manager.id, is_active=True)
    db.add(assigned_client)
    db.commit()
    db.add(SupervisorAssignment(supervisor_id=supervisor.id, manager_id=manager.id,
                                client_id=assigned_client.id, created_by_user_id=admin_client.admin.id))
    db.commit()
    assigned = create_employee(admin_client, client_id=assigned_client.id, location="Pune",
                               worker_category="Skilled", supervisor_id=supervisor.id)
    assert assigned.status_code == 201
    assert assigned.json()["supervisor_name"] == supervisor.full_name
    assert assigned.json()["validity"] == "INVALID"
    assert "Client" not in assigned.json()["missing_fields"]
    assert "Supervisor" not in assigned.json()["missing_fields"]

    unauthorized_supervisor = make_user("SUPERVISOR")
    wrong_supervisor = create_employee(admin_client, client_id=assigned_client.id,
                                       supervisor_id=unauthorized_supervisor.id)
    assert wrong_supervisor.status_code == 422


def test_validity_status_and_active_status_are_independent(admin_client, db, make_user):
    created = create_employee(admin_client, **complete_employee_fields(admin_client, db, make_user)).json()
    assert created["validity"] == "VALID"
    employee_id = created["id"]

    invalid_designation = admin_client.patch(f"/api/v1/employees/{employee_id}", json={"designation": " "})
    assert invalid_designation.status_code == 200
    assert invalid_designation.json()["validity"] == "INVALID"
    assert "Designation" in invalid_designation.json()["missing_fields"]

    restored_designation = admin_client.patch(
        f"/api/v1/employees/{employee_id}", json={"designation": "Security Guard"},
    )
    assert restored_designation.status_code == 200
    assert restored_designation.json()["validity"] == "VALID"

    invalid_active = admin_client.patch(f"/api/v1/employees/{employee_id}", json={"age": None})
    assert invalid_active.status_code == 200
    assert invalid_active.json()["validity"] == "INVALID"
    assert invalid_active.json()["status"] == "ACTIVE"
    assert "Age" in invalid_active.json()["missing_fields"]

    inactive_invalid = admin_client.patch(f"/api/v1/employees/{employee_id}", json={"is_active": False})
    assert inactive_invalid.status_code == 200
    assert inactive_invalid.json()["validity"] == "INVALID"
    assert inactive_invalid.json()["status"] == "INACTIVE"

    inactive_valid = admin_client.patch(f"/api/v1/employees/{employee_id}", json={"age": 32})
    assert inactive_valid.status_code == 200
    assert inactive_valid.json()["validity"] == "VALID"
    assert inactive_valid.json()["status"] == "INACTIVE"


def test_listing_search_filters_pagination_and_masks_mobile(admin_client, db, make_user):
    valid_fields = complete_employee_fields(admin_client, db, make_user)
    created = create_employee(admin_client, first_name="Asha", last_name="Rao", **valid_fields).json()
    create_employee(admin_client, first_name="Noor", last_name="Khan", is_active=False, **valid_fields)

    by_code = admin_client.get("/api/v1/employees", params={"q": created["employee_code"], "page": 1, "page_size": 1})
    assert by_code.status_code == 200
    assert by_code.json()["total"] == 1
    assert by_code.json()["items"][0]["mobile_masked"] == "******3210"

    by_full_name = admin_client.get("/api/v1/employees", params={"q": "Asha Rao"})
    assert by_full_name.json()["total"] == 1

    active = admin_client.get("/api/v1/employees", params={"status": "ACTIVE", "validity": "VALID"})
    assert active.json()["total"] == 1
    inactive = admin_client.get("/api/v1/employees", params={"status": "INACTIVE"})
    assert inactive.json()["total"] == 1

    page = admin_client.get("/api/v1/employees", params={"page": 1, "page_size": 1})
    assert page.json()["page"] == 1 and page.json()["page_size"] == 1 and page.json()["total_pages"] == 2


def test_employee_operations_are_admin_only(client, make_user):
    manager = make_user("MANAGER")
    login = client.post("/api/v1/auth/login", json={"identifier": manager.email, "password": "CorrectHorse42Battery"})
    response = client.get("/api/v1/employees")
    assert login.status_code == 200 and response.status_code == 403


def test_employee_audit_events_never_contain_sensitive_values(admin_client, db):
    response = create_employee(admin_client, bank_account_number="000012345678", ifsc_code="SBIN0001234")
    assert response.status_code == 201
    admin_client.patch(f"/api/v1/employees/{response.json()['id']}", json={"is_active": False})

    logs = db.scalars(select(AuditLog).where(AuditLog.target_type == "employee")).all()
    assert {row.action for row in logs} >= {"employee.create", "employee.status_change"}
    assert all(AADHAAR not in str(row.meta) and "000012345678" not in str(row.meta) for row in logs)


def test_employee_code_sequence_is_unique_under_concurrent_inserts():
    def insert_one(_):
        with SessionLocal() as session:
            employee = Employee()
            session.add(employee)
            session.flush()
            code = employee.employee_code
            session.commit()
            return code

    with ThreadPoolExecutor(max_workers=6) as pool:
        codes = list(pool.map(insert_one, range(12)))
    assert len(set(codes)) == len(codes)
    assert all(code.startswith("NSS") for code in codes)


def test_employee_creation_rejects_non_admin_and_unknown_employee_codes(admin_client, client, make_user):
    from fastapi.testclient import TestClient
    with TestClient(app) as anonymous:
        rejected = anonymous.post("/api/v1/employees", json=payload())
    assert rejected.status_code == 401
    supplied = admin_client.post("/api/v1/employees", json=payload(employee_code="NSS9999"))
    assert supplied.status_code == 422


def test_employee_options_return_only_current_client_supervisors(admin_client, db, make_user):
    manager = make_user("MANAGER")
    supervisor = make_user("SUPERVISOR")
    client_record = Client(client_name="Acme", manager_id=manager.id, is_active=True)
    db.add(client_record)
    db.commit()
    db.add(SupervisorAssignment(supervisor_id=supervisor.id, manager_id=manager.id,
                                client_id=client_record.id, created_by_user_id=admin_client.admin.id))
    db.commit()

    options = admin_client.get("/api/v1/employees/options", params={"client_id": client_record.id})
    assert options.status_code == 200
    assert options.json()["worker_categories"] == ["Skilled", "Semi-Skilled", "Unskilled"]
    assert [item["id"] for item in options.json()["supervisors"]] == [supervisor.id]
