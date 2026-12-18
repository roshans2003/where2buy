import { useCallback, useEffect, useState } from 'react';

export type Account = {
  id: string; name: string; email: string; role: 'user'|'admin'; verified: boolean; mustChangePassword: boolean;
  preferences: { city: string; units: 'km'|'mi'; currency: string; theme: 'dark'|'light'; notifications: boolean; timeZone: string };
};
export type Pagination = { page: number; total: number; pageSize: number };
export type List<T> = { items: T[]; pagination: Pagination };
export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number) { super(message); }
}
const root = '/api/v1';
async function checked(response: Response) {
  if (response.ok) return response;
  const info = await response.json().catch(() => ({}));
  throw new ApiError(info.error?.message ?? 'The service is temporarily unavailable.',info.error?.code ?? 'NETWORK',response.status);
}
let requestingToken: Promise<string> | undefined;
function getToken() {
  requestingToken ??= fetch(root+'/auth/csrf').then(checked).then(response => response.json()).then(data => data.token as string)
    .finally(() => { requestingToken = undefined; });
  return requestingToken;
}
export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  try {
    const headers: Record<string,string> = {};
    if (method !== 'GET') headers['X-CSRF-Token'] = await getToken();
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const response = await checked(await fetch(root+path,{ method, headers, body: data === undefined ? undefined : JSON.stringify(data), signal }));
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  } catch (error) {
    if (error instanceof ApiError || signal?.aborted) throw error;
    throw new ApiError(navigator.onLine ? 'The service could not be reached. Try again.' : 'You’re offline. Reconnect and try again.','NETWORK',0);
  }
}
export const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';
export function useData<T>(path?: string) {
  const [data,setData] = useState<T>();
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(Boolean(path));
  const [revision,setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value+1),[]);
  useEffect(() => {
    if (!path) { setData(undefined); setLoading(false); setError(''); return; }
    const controller = new AbortController();
    setError('');
    setLoading(true);
    api<T>(path,'GET',undefined,controller.signal).then(setData).catch(reason => {
      if (!controller.signal.aborted) { setError(message(reason)); setData(undefined); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  },[path,revision]);
  return { data,error,loading,refresh };
}
