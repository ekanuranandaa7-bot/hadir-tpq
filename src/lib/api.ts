import {
  LocalStoreError,
  dispatchLocalRequest,
  getLocalSessionToken,
  setLocalSessionToken,
} from './localStore';

let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  setLocalSessionToken(token);
}

export function getAuthToken(): string | null {
  return getLocalSessionToken();
}

export function setUnauthorizedHandler(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

export class ApiError extends Error {
  status: number;
  expired?: boolean;

  constructor(message: string, status: number, expired?: boolean) {
    super(message);
    this.status = status;
    this.expired = expired;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  try {
    return await dispatchLocalRequest<T>(path, options, getLocalSessionToken());
  } catch (err) {
    if (err instanceof LocalStoreError) {
      if (err.status === 401 && path !== '/api/auth/login' && onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
      throw new ApiError(err.message, err.status, err.expired);
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Terjadi kesalahan pada penyimpanan lokal.',
      500
    );
  }
}
