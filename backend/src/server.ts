import { resolve } from "node:path";
import { createApp } from "./app.ts";
import { getConfig, loadEnvFile } from "./config/env.ts";
import { closePool } from "./db/pool.ts";
import { startScheduler } from "./jobs/scheduler.ts";
import { prepareDummyHash } from "./lib/passwords.ts";

// Starts the HTTP server and the scheduled jobs, and stops both and closes the database pool on shutdown.
export function startServer(): void {
  loadEnvFile(envFilePath());
  const config = getConfig();
  const server = createApp().listen(config.PORT, () => {
    console.log(`API listening on http://localhost:${config.PORT}`);
  });
  prepareDummyHash();
  const stopScheduler = startScheduler();
  stopOnSignals(() => {
    stopScheduler();
    server.close(() => void closePool());
  });
}

// Every npm script runs in `backend/`, so the file is found the same way under tsx and from the built `dist/`.
function envFilePath(): string {
  return resolve(process.cwd(), ".env");
}

function stopOnSignals(stop: () => void): void {
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

startServer();
