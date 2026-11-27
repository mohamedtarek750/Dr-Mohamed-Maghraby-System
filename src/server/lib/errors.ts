export class ServiceError extends Error {
  constructor(public code: string, public status = 400, public details?: Record<string, unknown>) {
    super(code);
  }
}
export const fail = (code: string, status = 400, details?: Record<string, unknown>): never => {
  throw new ServiceError(code, status, details);
};

/** Error codes shown to users. Keys must exist in messages under "errors". */
export const isServiceError = (e: unknown): e is ServiceError => e instanceof ServiceError;
