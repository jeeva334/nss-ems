from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.core.constants import WORKER_CATEGORIES, ZONE_DEFINITIONS
from app.core.errors import AppError
from app.models import User, Zone, ZoneWageRate
from app.schemas.zone import (
    ZoneCreate,
    ZoneOut,
    ZoneRateOut,
    ZoneUpdate,
    ZoneWageConfigUpdate,
)
from app.services import audit_service
from app.services.db_guard import conflict_guard


_FIELDS = ("daily_wages", "basic_rate", "da_rate", "ot_wage")


def seed_predefined_zones(db: Session) -> None:
    """Ensure that the three original zones exist without duplicating them."""
    statement = insert(Zone).values(
        [
            {"code": code, "name": name}
            for code, name in ZONE_DEFINITIONS
        ]
    )

    db.execute(
        statement.on_conflict_do_nothing(
            index_elements=[Zone.code]
        )
    )
    db.commit()


def _to_out(zone: Zone) -> ZoneOut:
    saved = {
        rate.worker_category: rate
        for rate in zone.wage_rates
    }

    rates = []

    for category in WORKER_CATEGORIES:
        row = saved.get(category)

        rates.append(
            ZoneRateOut(
                worker_category=category,
                **{
                    field: getattr(row, field) if row is not None else None
                    for field in _FIELDS
                },
            )
        )

    configured = (
        len(saved) == len(WORKER_CATEGORIES)
        and all(
            getattr(saved[category], field) is not None
            for category in WORKER_CATEGORIES
            for field in _FIELDS
        )
    )

    return ZoneOut(
        id=zone.id,
        code=zone.code,
        name=zone.name,
        description=zone.description,
        is_active=zone.is_active,
        created_at=zone.created_at,
        updated_at=zone.updated_at,
        configured=configured,
        rates=rates,
    )


def list_zones(db: Session) -> list[ZoneOut]:
    zones = db.scalars(
        select(Zone)
        .options(selectinload(Zone.wage_rates))
        .order_by(Zone.code)
    ).all()

    return [_to_out(zone) for zone in zones]


def get_zone(
    db: Session,
    zone_id: int,
    *,
    lock: bool = False,
) -> Zone:
    statement = (
        select(Zone)
        .where(Zone.id == zone_id)
        .options(selectinload(Zone.wage_rates))
    )

    if lock:
        statement = statement.with_for_update()

    zone = db.scalar(statement)

    if zone is None:
        raise AppError(
            404,
            "zone_not_found",
            "Zone not found.",
        )

    return zone


def get_zone_out(db: Session, zone_id: int) -> ZoneOut:
    return _to_out(get_zone(db, zone_id))


def create_zone(
    db: Session,
    data: ZoneCreate,
    actor: User,
) -> ZoneOut:
    with conflict_guard(db):
        zone = Zone(
            code=data.code,
            name=data.name,
            description=data.description,
            is_active=True,
        )

        db.add(zone)
        db.flush()

        audit_service.record(
            db,
            "zone.create",
            actor.id,
            "zone",
            zone.id,
            {
                "code": zone.code,
                "name": zone.name,
                "description": zone.description,
            },
        )

        zone_id = zone.id
        db.commit()

    return get_zone_out(db, zone_id)


def update_zone(
    db: Session,
    zone_id: int,
    data: ZoneUpdate,
    actor: User,
) -> ZoneOut:
    changes = data.model_dump(exclude_unset=True)

    if not changes:
        raise AppError(
            422,
            "validation_error",
            "Provide at least one field to update.",
        )

    if "code" in changes and changes["code"] is None:
        raise AppError(
            422,
            "validation_error",
            "Zone code cannot be empty.",
        )

    if "name" in changes and changes["name"] is None:
        raise AppError(
            422,
            "validation_error",
            "Zone name cannot be empty.",
        )

    with conflict_guard(db):
        zone = get_zone(db, zone_id, lock=True)

        previous = {
            "code": zone.code,
            "name": zone.name,
            "description": zone.description,
        }

        for field, value in changes.items():
            setattr(zone, field, value)

        zone.updated_at = datetime.now(timezone.utc)

        db.flush()

        audit_service.record(
            db,
            "zone.update",
            actor.id,
            "zone",
            zone.id,
            {
                "previous": previous,
                "new": {
                    "code": zone.code,
                    "name": zone.name,
                    "description": zone.description,
                },
                "updated_fields": sorted(changes),
            },
        )

        db.commit()

    return get_zone_out(db, zone_id)


def set_status(
    db: Session,
    zone_id: int,
    is_active: bool,
    actor: User,
) -> ZoneOut:
    with conflict_guard(db):
        zone = get_zone(db, zone_id, lock=True)

        if zone.is_active == is_active:
            raise AppError(
                409,
                "invalid_transition",
                f"Zone is already {'active' if is_active else 'inactive'}.",
            )

        previous_status = zone.is_active

        zone.is_active = is_active
        zone.updated_at = datetime.now(timezone.utc)

        audit_service.record(
            db,
            "zone.status_change",
            actor.id,
            "zone",
            zone.id,
            {
                "zone_name": zone.name,
                "from": "active" if previous_status else "inactive",
                "to": "active" if is_active else "inactive",
            },
        )

        db.commit()

    return get_zone_out(db, zone_id)


def update_wages(
    db: Session,
    zone_id: int,
    data: ZoneWageConfigUpdate,
    actor: User,
) -> ZoneOut:
    with conflict_guard(db):
        zone = get_zone(db, zone_id, lock=True)

        rows = db.scalars(
            select(ZoneWageRate)
            .where(ZoneWageRate.zone_id == zone.id)
            .with_for_update()
        ).all()

        previous = {
            row.worker_category: {
                field: f"{getattr(row, field):.2f}"
                for field in _FIELDS
            }
            for row in rows
        }

        by_category = {
            row.worker_category: row
            for row in rows
        }

        now = datetime.now(timezone.utc)

        for item in data.rates:
            values = {
                field: getattr(item, field)
                for field in _FIELDS
            }

            row = by_category.get(item.worker_category)

            if row is None:
                row = ZoneWageRate(
                    zone=zone,
                    worker_category=item.worker_category,
                    **values,
                    created_at=now,
                    updated_at=now,
                )
                db.add(row)
            else:
                for field, value in values.items():
                    setattr(row, field, value)

                row.updated_at = now

        zone.updated_at = now

        db.flush()

        audit_service.record(
            db,
            "zone.wages_update",
            actor.id,
            "zone",
            zone.id,
            {
                "zone_name": zone.name,
                "categories": list(WORKER_CATEGORIES),
                "previous": previous,
                "new": {
                    item.worker_category: {
                        field: f"{getattr(item, field):.2f}"
                        for field in _FIELDS
                    }
                    for item in data.rates
                },
            },
        )

        db.commit()

    return _to_out(get_zone(db, zone_id))