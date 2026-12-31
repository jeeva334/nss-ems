from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.constants import ADMIN, MANAGER, SUPERVISOR
from app.db.session import get_db
from app.models import User
from app.schemas.zone import (
    ZoneCreate,
    ZoneListOut,
    ZoneOut,
    ZoneStatusUpdate,
    ZoneUpdate,
    ZoneWageConfigUpdate,
)
from app.services import zone_service


router = APIRouter(prefix="/zones", tags=["zones"])

read_roles = require_roles(ADMIN, MANAGER, SUPERVISOR)
admin_only = require_roles(ADMIN)


@router.get("", response_model=ZoneListOut)
def list_zones(
    db: Session = Depends(get_db),
    _: User = Depends(read_roles),
):
    return ZoneListOut(items=zone_service.list_zones(db))


@router.post("", response_model=ZoneOut, status_code=201)
def create_zone(
    body: ZoneCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(admin_only),
):
    return zone_service.create_zone(db, body, admin)


@router.get("/{zone_id}", response_model=ZoneOut)
def get_zone(
    zone_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(read_roles),
):
    return zone_service.get_zone_out(db, zone_id)


@router.patch("/{zone_id}", response_model=ZoneOut)
def update_zone(
    zone_id: int,
    body: ZoneUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(admin_only),
):
    return zone_service.update_zone(db, zone_id, body, admin)


@router.patch("/{zone_id}/status", response_model=ZoneOut)
def update_zone_status(
    zone_id: int,
    body: ZoneStatusUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(admin_only),
):
    return zone_service.set_status(
        db,
        zone_id,
        body.is_active,
        admin,
    )


@router.put("/{zone_id}/wages", response_model=ZoneOut)
def update_zone_wages(
    zone_id: int,
    body: ZoneWageConfigUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(admin_only),
):
    return zone_service.update_wages(db, zone_id, body, admin)