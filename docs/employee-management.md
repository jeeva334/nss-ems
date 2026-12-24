# Employee Management

Employee records are separate from login accounts in `users`. Employee codes use the `NSS` prefix and are allocated by PostgreSQL; login accounts keep their existing `EMP` identifiers.

## Access and routes

Only Admins can access the employee module because it stores personal and financial information.

- `/employees` — server-filtered employee listing
- `/employees/new` — create an employee
- `/employees/:employeeId` — employee details
- `/employees/:employeeId/edit` — edit an employee

The API is under `/api/v1/employees`. List results are paginated and never include Aadhaar, bank account, EPFO, or ESIC values.

## Employee data rules

- First Name and Last Name are required when creating an employee. All other details may be left blank; the server generates the employee code, defaults the Active checkbox to on, and marks an incomplete employee Invalid.
- If supplied, age must be between 18 and 100 because a narrower company age policy was not present in the portal.
- Supplied mobile and Aadhaar values are format-checked. Aadhaar also uses the Verhoeff checksum; this does not verify the number with UIDAI.
- Assignment can be left entirely blank. When supplied, the client must exist and be active; a location must match that client's saved location, and a Supervisor must be active and assigned to that client.
- EPFO, ESIC, bank account, and IFSC are independently optional. Supplied values are format-checked.
- Validity is calculated by the backend. A Valid employee needs a generated employee code plus first and last name, age, designation, joining date, client, matching location, worker category, assigned active Supervisor, mobile, Aadhaar, EPFO, ESIC, bank account number, and IFSC. Any missing required-for-validity field makes the record Invalid.
- Active/Inactive status is independent of validity. An inactive employee can still be Valid when all completeness requirements are met.
- Invalid supplied formats are rejected with field-level errors; missing required-for-validity values can be saved, remain Invalid, and be completed later.
- Validity is calculated by the backend and is independent of Active/Inactive status.

## Encrypting employee identifiers

The portal encrypts Aadhaar, EPFO, ESIC, and bank account values with AES-GCM before they are stored. API responses contain only masked values. Production startup requires a dedicated 32-byte key supplied as 64 hexadecimal characters through `EMPLOYEE_PII_ENCRYPTION_KEY`.

Generate a key in a secure environment:

```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

Place the resulting key in the backend environment configuration or secrets manager. Keep it stable and backed up separately from the database; stored identifiers cannot be decrypted if the key is lost. Local/test environments fall back to a key derived from `SECRET_KEY` when no dedicated key is set. Set the dedicated key before storing real employee data.

## Migration

Install backend requirements and apply the migration from the backend directory:

```powershell
pip install -r requirements.txt
alembic upgrade head
```

Revision `b7c42f9d11e0` adds the employee table, a PostgreSQL employee-code sequence, and an immutability trigger. It does not alter existing client, user, zone, or Supervisor assignment rows.

Revision `c5f1d8a09b37` recalculates stored employee validity against the full checklist. It does not change table columns; employee detail columns were nullable from the initial employee migration.

To remove the module schema, downgrade to `a824f15b92d0`:

```powershell
alembic downgrade a824f15b92d0
```

This downgrade drops the employee table and its sequence, including all employee records. Export or back up employee records before downgrading.
