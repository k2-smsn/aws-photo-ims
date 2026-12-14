import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { APP_DELETE_TABLES } from "../scripts/app-user-grants.ts";

// On AWS the API's database user may delete only from the tables in `scripts/app-user-grants.ts`. This test reads
// the API's source, so a new DELETE on any other table fails here instead of on the deployed site.

describe("database user rights", () => {
  it("deletes only from tables the API user may delete from", async () => {
    const tables = await deletedTables(fileURLToPath(new URL("../src", import.meta.url)));

    expect([...tables].sort()).toEqual([...APP_DELETE_TABLES].sort());
  });
});

const DELETE_STATEMENT = /\bDELETE\s+FROM\s+`?(\w+)`?/gi;

async function deletedTables(folder: string): Promise<Set<string>> {
  const files = await sourceFiles(folder);
  const texts = await Promise.all(files.map((file) => readFile(file, "utf8")));
  return new Set(texts.flatMap((text) => [...text.matchAll(DELETE_STATEMENT)].map((match) => match[1]!)));
}

async function sourceFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}
