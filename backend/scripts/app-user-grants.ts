// RIGHTS OF THE API'S DATABASE USER
// On AWS the API connects as its own user with only these rights, and the master user is kept for setting up the
// database. Records are never deleted, so DELETE is granted only on ROLE_PERMISSIONS, where removing a row is how
// an admin takes a permission away from a role. A backend test checks that no other table is deleted from.

export const APP_USER_HOST = "%";

export const APP_DATABASE_RIGHTS = ["SELECT", "INSERT", "UPDATE"] as const;

export const APP_DELETE_TABLES = ["ROLE_PERMISSIONS"] as const;
