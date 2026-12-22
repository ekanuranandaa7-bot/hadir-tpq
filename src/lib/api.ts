let authTokenInMemory: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authTokenInMemory = token;
}

export function getAuthToken(): string | null {
  return authTokenInMemory;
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
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (authTokenInMemory) {
    headers.Authorization = `Bearer ${authTokenInMemory}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  let data: unknown = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  }

  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as {
      error?: string;
      expired?: boolean;
    };
    const msg = errObj.error || `Terjadi kesalahan (${res.status}).`;
    if (res.status === 401 && path !== '/api/auth/login' && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    throw new ApiError(msg, res.status, errObj.expired);
  }

  return data as T;
}
