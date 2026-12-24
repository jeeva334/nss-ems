from sqlalchemy import func, select

from app.core.constants import WORKER_CATEGORIES
from app.models import AuditLog, Zone
from app.services.zone_service import seed_predefined_zones


def login(client, user):
    response = client.post("/api/v1/auth/login", json={"identifier": user.email, "password": "CorrectHorse42Battery"})
    assert response.status_code == 200
    client.headers["X-CSRF-Token"] = response.json()["csrf_token"]


def sample_rates(value="600.25"):
    return [
        {"worker_category": category, "daily_wages": value, "basic_rate": "400.10", "da_rate": "100.05", "ot_wage": "120.50"}
        for category in WORKER_CATEGORIES
    ]


def test_migration_seeds_exactly_three_zones_and_seed_is_idempotent(db):
    names = db.scalars(select(Zone.name).order_by(Zone.code)).all()
    assert names == ["Zone A", "Zone B", "Zone C"]

    seed_predefined_zones(db)
    seed_predefined_zones(db)
    assert db.scalar(select(func.count()).select_from(Zone)) == 3


def test_zone_list_requires_auth_and_returns_missing_rates_as_null(client, make_user):
    assert client.get("/api/v1/zones").status_code == 401
    manager = make_user("MANAGER")
    login(client, manager)

    response = client.get("/api/v1/zones")
    assert response.status_code == 200
    items = response.json()["items"]
    assert [zone["name"] for zone in items] == ["Zone A", "Zone B", "Zone C"]
    assert len(items) == 3
    assert all(zone["configured"] is False and zone["updated_at"] is None for zone in items)
    assert all([rate["worker_category"] for rate in zone["rates"]] == list(WORKER_CATEGORIES) for zone in items)
    assert all(all(rate[field] is None for field in ("daily_wages", "basic_rate", "da_rate", "ot_wage"))
               for zone in items for rate in zone["rates"])


def test_admin_saves_all_twelve_decimal_rates_and_audit_in_one_update(admin_client, db):
    zone = db.scalar(select(Zone).where(Zone.code == "A"))
    response = admin_client.put(f"/api/v1/zones/{zone.id}/wages", json={"rates": sample_rates()})
    assert response.status_code == 200
    saved = response.json()
    assert saved["configured"] is True
    assert saved["updated_at"] is not None
    assert len(saved["rates"]) == 3
    for item in saved["rates"]:
        assert item["daily_wages"] == "600.25"
        assert item["basic_rate"] == "400.10"
        assert item["da_rate"] == "100.05"
        assert item["ot_wage"] == "120.50"

    event = db.scalar(select(AuditLog).where(AuditLog.action == "zone.wages_update"))
    assert event is not None
    assert event.actor_user_id == admin_client.admin.id
    assert event.target_type == "zone" and event.target_id == str(zone.id)
    assert event.meta["zone_name"] == "Zone A"
    assert set(event.meta["new"]) == set(WORKER_CATEGORIES)
    assert event.meta["new"]["Skilled"]["daily_wages"] == "600.25"


def test_zone_detail_and_unknown_id(client, make_user):
    user = make_user("SUPERVISOR")
    login(client, user)
    assert client.get("/api/v1/zones/1").status_code == 200
    missing = client.get("/api/v1/zones/999999")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "zone_not_found"


def test_only_admin_can_change_wages(client, make_user):
    manager = make_user("MANAGER")
    login(client, manager)
    response = client.put("/api/v1/zones/1/wages", json={"rates": sample_rates()})
    assert response.status_code == 403


def test_invalid_wage_payloads_do_not_partially_update(admin_client, db):
    zone = db.scalar(select(Zone).where(Zone.code == "B"))
    valid = admin_client.put(f"/api/v1/zones/{zone.id}/wages", json={"rates": sample_rates()})
    assert valid.status_code == 200
    previous = valid.json()

    negative = sample_rates()
    negative[0]["daily_wages"] = "-1.00"
    assert admin_client.put(f"/api/v1/zones/{zone.id}/wages", json={"rates": negative}).status_code == 422

    too_precise = sample_rates()
    too_precise[0]["daily_wages"] = "1.001"
    assert admin_client.put(f"/api/v1/zones/{zone.id}/wages", json={"rates": too_precise}).status_code == 422

    duplicate = sample_rates()
    duplicate[2]["worker_category"] = duplicate[1]["worker_category"]
    assert admin_client.put(f"/api/v1/zones/{zone.id}/wages", json={"rates": duplicate}).status_code == 422
    assert admin_client.put(f"/api/v1/zones/{zone.id}/wages", json={"rates": sample_rates("NaN")}).status_code == 422

    after = admin_client.get(f"/api/v1/zones/{zone.id}").json()
    assert after == previous


def test_update_unknown_zone_is_404(admin_client):
    response = admin_client.put("/api/v1/zones/999999/wages", json={"rates": sample_rates()})
    assert response.status_code == 404


def test_client_zone_selection_uses_the_canonical_zone_records(admin_client):
    created = admin_client.post("/api/v1/clients", json={
        "client_name": "Zone-linked Client",
        "legal_name": "Zone-linked Client Private Limited",
        "zone": "Zone A",
        "phone": "9876543210",
    })
    assert created.status_code == 201
    client_id = created.json()["id"]
    assert created.json()["zone"] == "Zone A"

    updated = admin_client.patch(f"/api/v1/clients/{client_id}", json={"zone": "Zone B"})
    assert updated.status_code == 200
    assert updated.json()["zone"] == "Zone B"
