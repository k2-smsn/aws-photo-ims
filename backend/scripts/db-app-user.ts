import { createConnection, type Connection } from "mysql2/promise";
import { getConfig, type Config } from "../src/config/env.ts";
import { sslOptions } from "../src/db/ssl.ts";
import { adminConfig } from "./admin-config.ts";
import { APP_DATABASE_RIGHTS, APP_DELETE_TABLES, APP_USER_HOST } from "./app-user-grants.ts";

// `npm run db:app-user` makes sure the API's database user exists with the password and the rights it should have.
// It logs in with the master login from `.env.admin` and takes the API user's name and password from `.env`
// (DB_USER and DB_PASSWORD). Rights are revoked and granted again on every run, so they always match
// `scripts/app-user-grants.ts`. The deploy runs it each time; running it twice changes nothing.
export async function main(): Promise<void> {
  const admin = adminConfig();
  const app = appLogin(admin);
  const connection = await connectAsAdmin(admin);
  try {
    await ensureUser(connection, app.user, app.password);
    await resetRights(connection, app.user, admin.DB_NAME);
  } finally {
    await connection.end();
  }
  console.log(`Database user ${app.user} has ${describeRights()} on ${admin.DB_NAME}`);
}

interface AppLogin {
  user: string;
  password: string;
}

// `adminConfig` replaced DB_USER with the master user, so the API's own login is read from the plain settings.
function appLogin(admin: Config): AppLogin {
  const { DB_USER: user, DB_PASSWORD: password } = getConfig();
  if (user === admin.DB_USER)
    throw new Error("DB_USER in .env is the master user; set the API's own user there");
  if (password.length < 16) throw new Error("The API user's DB_PASSWORD must be at least 16 characters");
  return { user, password };
}

async function connectAsAdmin(admin: Config): Promise<Connection> {
  return createConnection({
    host: admin.DB_HOST,
    port: admin.DB_PORT,
    user: admin.DB_USER,
    password: admin.DB_PASSWORD,
    ssl: sslOptions(admin),
  });
}

async function ensureUser(connection: Connection, user: string, password: string): Promise<void> {
  await connection.query("CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?", [user, APP_USER_HOST, password]);
  await connection.query("ALTER USER ?@? IDENTIFIED BY ?", [user, APP_USER_HOST, password]);
}

async function resetRights(connection: Connection, user: string, database: string): Promise<void> {
  await connection.query("REVOKE ALL PRIVILEGES, GRANT OPTION FROM ?@?", [user, APP_USER_HOST]);
  await connection.query(`GRANT ${APP_DATABASE_RIGHTS.join(", ")} ON ??.* TO ?@?`, [
    database,
    user,
    APP_USER_HOST,
  ]);
  for (const table of APP_DELETE_TABLES) {
    await connection.query("GRANT DELETE ON ??.?? TO ?@?", [database, table, user, APP_USER_HOST]);
  }
}

function describeRights(): string {
  return `${APP_DATABASE_RIGHTS.join(", ")} and DELETE on ${APP_DELETE_TABLES.join(", ")}`;
}

await main();
