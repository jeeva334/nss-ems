ADMIN, MANAGER, SUPERVISOR = "ADMIN", "MANAGER", "SUPERVISOR"
ROLES = (ADMIN, MANAGER, SUPERVISOR)
PENDING, ACTIVE, INACTIVE = "PENDING", "ACTIVE", "INACTIVE"
USER_STATUSES = (PENDING, ACTIVE, INACTIVE)
CLIENT_STATUSES = (ACTIVE, INACTIVE)
ZONE_DEFINITIONS = (("A", "Zone A"), ("B", "Zone B"), ("C", "Zone C"))
CLIENT_ZONES = tuple(name for _, name in ZONE_DEFINITIONS)
WORKER_CATEGORIES = ("Skilled", "Semi-Skilled", "Unskilled")
INDIAN_STATES_UTS = (
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
    "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra",
    "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim",
    "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
    "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu",
    "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
)


def sql_in(values) -> str:
    return ", ".join(f"'{v}'" for v in values)
