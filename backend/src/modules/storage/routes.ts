import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Router, type Request } from "express";
import { AppError } from "../../lib/app-error.ts";
import { localDriver, localPath, verifyToken } from "../../lib/storage/local-driver.ts";

// `PUT` and `GET /api/storage/:token`
// Serve the local driver's signed URLs, the way S3 serves presigned ones. Mounted only when STORAGE_DRIVER is
// `local`, and before the JSON parser, because uploads arrive as raw bytes.
export const localStorageRouter = Router();

localStorageRouter.put("/:token", async (req, res) => {
  const token = verifyToken(req.params.token as string, "put");
  if ((await localDriver.objectSize(token.key)) !== null)
    throw new AppError(409, "ALREADY_UPLOADED", "This link was already used");
  await saveUpload(req, localPath(token.key), token.size ?? 0);
  res.json({ stored: true });
});

localStorageRouter.get("/:token", async (req, res) => {
  const token = verifyToken(req.params.token as string, "get");
  const path = localPath(token.key);
  if ((await localDriver.objectSize(token.key)) === null)
    throw new AppError(404, "NOT_FOUND", "File not found");
  res.attachment(token.name ?? "delivery.zip");
  await pipeline(createReadStream(path), res);
});

// Writes to a temporary file first and keeps it only if it has exactly the signed size, as S3 does, so a partial,
// oversized or undersized file is never kept.
async function saveUpload(req: Request, path: string, sizeBytes: number): Promise<void> {
  const partial = `${path}.part`;
  await mkdir(dirname(path), { recursive: true });
  try {
    await pipeline(req, exactBytes(sizeBytes), createWriteStream(partial));
    await rename(partial, path);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

function exactBytes(sizeBytes: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      if (seen > sizeBytes) done(new AppError(413, "FILE_TOO_LARGE", "The file is larger than declared"));
      else done(null, chunk);
    },
    flush(done) {
      if (seen < sizeBytes) done(new AppError(400, "SIZE_MISMATCH", "The file is smaller than declared"));
      else done();
    },
  });
}
