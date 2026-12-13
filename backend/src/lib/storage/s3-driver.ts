import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getConfig } from "../../config/env.ts";
import type { StorageDriver } from "./types.ts";

// S3 STORAGE
// Presigned PUT URLs cannot cap the size, so the API checks the stored object's size before it accepts a
// delivery. The bucket's CORS rules must allow PUT from the site's origin.

let client: S3Client | undefined;

export const s3Driver: StorageDriver = {
  async uploadUrl(key, _maxBytes, expiresSeconds) {
    const command = new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: "application/zip" });
    return getSignedUrl(s3(), command, { expiresIn: expiresSeconds });
  },

  async downloadUrl(key, fileName, expiresSeconds) {
    const command = new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentDisposition: `attachment; filename="${fileName.replace(/["\\]/g, "")}"`,
    });
    return getSignedUrl(s3(), command, { expiresIn: expiresSeconds });
  },

  async objectSize(key) {
    try {
      const head = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
      return head.ContentLength ?? null;
    } catch (error) {
      if ((error as { name?: string }).name === "NotFound") return null;
      throw error;
    }
  },
};

function s3(): S3Client {
  client ??= new S3Client({ region: getConfig().AWS_REGION });
  return client;
}

function bucket(): string {
  return getConfig().S3_BUCKET;
}
