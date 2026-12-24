from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.constants import ADMIN, MANAGER, SUPERVISOR
from app.db.session import get_db
from app.models import User
from app.schemas.zone import ZoneListOut, ZoneOut, ZoneWageConfigUpdate
from app.services import zone_service

router = APIRouter(prefix="/zones", tags=["zones"])
read_roles = require_roles(ADMIN, MANAGER, SUPERVISOR)
admin_only = require_roles(ADMIN)


@router.get("", response_model=ZoneListOut)
def list_zones(db: Session = Depends(get_db), _: User = Depends(read_roles)):
    return ZoneListOut(items=zone_service.list_zones(db))


@router.get("/{zone_id}", response_model=ZoneOut)
def get_zone(zone_id: int, db: Session = Depends(get_db), _: User = Depends(read_roles)):
    return zone_service.get_zone_out(db, zone_id)


@router.put("/{zone_id}/wages", response_model=ZoneOut)
def update_zone_wages(zone_id: int, body: ZoneWageConfigUpdate, db: Session = Depends(get_db),
                      admin: User = Depends(admin_only)):
    return zone_service.update_wages(db, zone_id, body, admin)
