# Attendance Management

Attendance uses the existing employee-to-client assignment, Manager ownership, Supervisor mapping, authentication, CSRF protection, and audit log. The backend enforces every client and employee scope; browser filtering is for convenience only.

## Eligibility and totals

- A client is visible to Admins, to its assigned Manager, or to a Supervisor currently assigned to that client.
- A Manager can manage all employees assigned to an authorized client. A Supervisor can manage only employees whose current `supervisor_id` is that Supervisor.
- An employee can be marked when the employee is active, assigned to the selected client, and the selected date is on or after the employee's date of joining. Employees without a joining date are eligible from the beginning of the selected period.
- Attendance cannot be marked for a future date. There is no employee end-date field or finalized attendance-period feature in the existing portal.
- Daily summary cards count eligible employees for the selected date. Monthly summary values count employee-days from the start of each employee's employment in that month through the earlier of the month end or today. Future dates are excluded. Not Marked is calculated separately and is never treated as Absent.
- Statuses are Present (`P`), Absent (`A`), Weekly Off (`WO`), Leave (`L`), and Holiday (`H`). Not Marked (`-`) means no saved record; clearing a saved status deletes the record.
- The existing portal has no leave approval, holiday calendar, weekly-off schedule, or finalized-period rules. A confirmed bulk update overwrites saved status for its target employees; the confirmation dialog reports the number of existing records that will change or clear.
- Duty and overtime are stored as decimal hours from 0 through 24 per employee and date. Monthly grid columns show the saved monthly totals; clicking an OT or Duty total opens the selected date editor.

## API

All endpoints use the existing authenticated session cookie and CSRF token for writes.

### `GET /api/v1/attendance/clients`

Returns authorized client options. Admins receive all clients; Managers receive their own clients; Supervisors receive clients currently mapped to them.

### `GET /api/v1/attendance?client_id=3&month=10&year=2026&selected_date=2026-10-24`

Returns the month grid records, eligible employee rows, daily summary, month-to-date employee-day summary, timezone, and optimistic concurrency snapshot tokens for the selected day and grid dates.

### `POST /api/v1/attendance/bulk`

Apply one status to every eligible employee or only explicitly selected IDs. `status: null` clears saved attendance. Employee counts are always calculated on the server.

```json
{
  "client_id": 3,
  "attendance_date": "2026-10-24",
  "status": "P",
  "scope": "all_eligible_employees",
  "expected_snapshot": "<64-character snapshot token>"
}
```

Selected employees use `scope: "selected_employees"` and include `employee_ids`. The response returns `created`, `updated`, `cleared`, `skipped`, `affected`, and `overwritten` counts.

### `PUT /api/v1/attendance/records`

Create, update, or clear one employee's attendance. Optional `duty_hours` and `overtime_hours` update the corresponding daily hours.

```json
{
  "client_id": 3,
  "employee_id": 42,
  "attendance_date": "2026-10-24",
  "status": "P",
  "duty_hours": 8,
  "overtime_hours": 1.5,
  "expected_snapshot": "<64-character snapshot token>"
}
```

If another update changes the selected-date records after the page loaded, write requests return `409 attendance_changed`; reload the report and review it before retrying. Writes, audit events, and bulk changes commit in one database transaction.

## Migration and startup

From the `backend` directory, apply the additive migration:

```powershell
alembic upgrade head
```

Then start the FastAPI and Vite applications using the existing project commands. The migration creates only `attendance_records`; it does not change or clear existing employee, client, user, or audit data.

## Export

The page downloads a CSV for the selected client's month. It uses the authorized attendance report already returned by the backend and includes one column per calendar date, OT hours, Duty hours, Present, and Absent totals.
