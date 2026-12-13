import { readFileSync } from "node:fs";
import type { SslOptions } from "mysql2";
import type { Config } from "../config/env.ts";

// TLS FOR DATABASE CONNECTIONS
// MySQL 8.4 logs users in with caching_sha2_password, which needs TLS for the first login. The mode `local`
// encrypts the connection to the self-signed certificate that a local server creates for itself; it is only
// for a server on 127.0.0.1. The mode `verify` checks the certificate against a CA bundle, such as the RDS one.
export function sslOptions(config: Config): SslOptions | undefined {
  if (config.DB_SSL === "local") return { rejectUnauthorized: false };
  if (config.DB_SSL === "verify") return { ca: readCaBundle(config.DB_SSL_CA), rejectUnauthorized: true };
  return undefined;
}

function readCaBundle(path: string | undefined): string {
  if (!path) throw new Error("DB_SSL_CA must point to a CA bundle when DB_SSL is verify");
  return readFileSync(path, "utf8");
}
