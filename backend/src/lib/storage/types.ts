// A place to keep delivery files. Uploads and downloads go straight between the browser and the store through
// short-lived signed URLs, so file bytes never pass through the API on S3. An upload URL is bound to the exact
// size the uploader declared, which the API has checked against the limit, and the store refuses any other size.
// An uploaded file counts as pending until `markAccepted`; the S3 bucket removes pending files after two days.
export interface StorageDriver {
  uploadUrl(key: string, sizeBytes: number, expiresSeconds: number): Promise<string>;
  downloadUrl(key: string, fileName: string, expiresSeconds: number): Promise<string>;
  objectSize(key: string): Promise<number | null>;
  markAccepted(key: string): Promise<void>;
}
