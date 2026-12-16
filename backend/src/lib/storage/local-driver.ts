import { createHmac, timingSafeEqual } from "node:crypto";
import { stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { getConfig } from "../../config/env.ts";
import { AppError } from "../app-error.ts";
import type { StorageDriver } from "./types.ts";

// LOCAL STORAGE
// Mimics S3 presigned URLs for development: files live under STORAGE_LOCAL_DIR, and each URL carries a token
// signed with JWT_SECRET that names the key, the operation, the expiry and, for uploads, the exact size. The
// routes in `backend/src/modules/storage/routes.ts` serve those URLs.

export interface StorageToken {
  key: string;
  op: "put" | "get";
  exp: number;
  size?: number;
  name?: string;
}

export const localDriver: StorageDriver = {
  async uploadUrl(key, sizeBytes, expiresSeconds) {
    return `/api/storage/${signToken({ key, op: "put", exp: expiry(expiresSeconds), size: sizeBytes })}`;
  },

  async downloadUrl(key, fileName, expiresSeconds) {
    return `/api/storage/${signToken({ key, op: "get", exp: expiry(expiresSeconds), name: fileName })}`;
  },

  // Local files have no lifecycle rule, so there is nothing to mark.
  async markAccepted() {},

  async objectSize(key) {
    try {
      return (await stat(localPath(key))).size;
    } catch {
      return null;
    }
  },
};

export function verifyToken(token: string, op: StorageToken["op"]): StorageToken {
  const [payload = "", signature = ""] = token.split(".");
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  const valid = expected.length === actual.length && timingSafeEqual(expected, actual);
  const data = valid
    ? (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as StorageToken)
    : null;
  if (!data || data.op !== op || data.exp < Date.now() / 1000) {
    throw new AppError(403, "LINK_EXPIRED", "This link is not valid or has expired");
  }
  return data;
}

// Keys are made by the API, but the path is still checked to stay inside the storage folder.
export function localPath(key: string): string {
  const base = resolve(process.cwd(), getConfig().STORAGE_LOCAL_DIR);
  const path = resolve(base, key);
  if (!path.startsWith(base + sep)) throw new AppError(400, "BAD_KEY", "Invalid storage key");
  return path;
}

function signToken(data: StorageToken): string {
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function sign(payload: string): string {
  return createHmac("sha256", getConfig().JWT_SECRET).update(`storage:${payload}`).digest("base64url");
}

function expiry(seconds: number): number {
  return Math.floor(Date.now() / 1000) + seconds;
}
