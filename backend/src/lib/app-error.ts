// An error the API reports to the client as is. The code is a stable machine-readable name, such as
// `EMAIL_TAKEN`, and the status is the HTTP status of the response.
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}
