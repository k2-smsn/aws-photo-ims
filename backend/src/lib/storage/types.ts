// A place to keep delivery files. Uploads and downloads go straight between the browser and the store through
// short-lived signed URLs, so file bytes never pass through the API on S3.
export interface StorageDriver {
  uploadUrl(key: string, maxBytes: number, expiresSeconds: number): Promise<string>;
  downloadUrl(key: string, fileName: string, expiresSeconds: number): Promise<string>;
  objectSize(key: string): Promise<number | null>;
}
