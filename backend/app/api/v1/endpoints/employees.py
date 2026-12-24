from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.constants import ADMIN
from app.db.session import get_db
from app.models import User
from app.schemas.employee import EmployeeCreate, EmployeeDetailOut, EmployeeListOut, EmployeeUpdate
from app.services import employee_service

router = APIRouter(prefix="/employees", tags=["employees"])
admin_only = require_roles(ADMIN)


@router.get("", response_model=EmployeeListOut)
def list_employees(
    q: str | None = Query(None, max_length=100),
    client_id: int | None = Query(None, ge=1),
    status: Literal["ACTIVE", "INACTIVE"] | None = None,
    validity: Literal["VALID", "INVALID"] | None = None,
    page: int = Query(1, ge=1, le=100000),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    _: User = Depends(admin_only),
):
    return employee_service.list_employees(db, q, client_id, status, validity, page, page_size)


@router.get("/options")
def get_employee_options(
    client_id: int | None = Query(None, ge=1),
    db: Session = Depends(get_db),
    _: User = Depends(admin_only),
):
    return employee_service.employee_options(db, client_id)


@router.post("", response_model=EmployeeDetailOut, status_code=201)
def create_employee(body: EmployeeCreate, db: Session = Depends(get_db), actor: User = Depends(admin_only)):
    return employee_service.create_employee(db, body, actor)


@router.get("/{employee_id}", response_model=EmployeeDetailOut)
def get_employee(employee_id: int, db: Session = Depends(get_db), _: User = Depends(admin_only)):
    return employee_service.get_employee_detail(db, employee_id)


@router.patch("/{employee_id}", response_model=EmployeeDetailOut)
def update_employee(
    employee_id: int,
    body: EmployeeUpdate,
    db: Session = Depends(get_db),
    actor: User = Depends(admin_only),
):
    return employee_service.update_employee(db, employee_id, body, actor)
