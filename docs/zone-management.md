# Zone Management

Zone A, Zone B and Zone C are seeded by Alembic. Wage values are not seeded; an administrator enters all four rates for Skilled, Semi-Skilled and Unskilled in the edit screen.

## Database setup

From `backend/`, configure `DATABASE_URL` for the intended PostgreSQL database, activate the backend virtual environment, then run:

```powershell
alembic upgrade head
```

The current Zone Management revision is `a824f15b92d0`. The migration preserves existing client zone labels by mapping them to `zones.id`; client assignments and manager/supervisor relationships remain attached to the same client rows.

To return to the schema before Zone Management, run:

```powershell
alembic downgrade d41b8c73a920
```

The downgrade restores each client's text zone value. It drops `zone_wage_rates` and `zones`, so export or back up any wage configurations before downgrading.

## API access

- `GET /api/v1/zones` and `GET /api/v1/zones/{zone_id}` are available to ADMIN, MANAGER and SUPERVISOR users.
- `PUT /api/v1/zones/{zone_id}/wages` is ADMIN-only and requires all three worker categories with all four non-negative monetary amounts.
- The Add Client and Client Details zone selectors load the canonical zone names from `GET /api/v1/zones`.
