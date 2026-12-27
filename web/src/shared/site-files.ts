import { AppError, isOnline } from './errors.ts';
import type { Guard } from './guards.ts';

const RESPONSE_TIMEOUT_MS = 20000;
const DOWNLOAD_TIMEOUT_MS = 120000;

const letNodeExitDespite = (timer: number | { unref?(): unknown }) => {
  if (typeof timer === 'object') timer.unref?.();
};
const failureKind = () => (isOnline() ? 'site-file-missing' : 'offline');

export async function fetchSiteFile(url: string | URL): Promise<Response> {
  const aborter = new AbortController();
  const responseTimer = setTimeout(() => aborter.abort(), RESPONSE_TIMEOUT_MS);
  letNodeExitDespite(setTimeout(() => aborter.abort(), DOWNLOAD_TIMEOUT_MS));
  let response;
  try {
    response = await fetch(url, { signal: aborter.signal });
  } catch (e) {
    throw new AppError(failureKind(), `${url} did not come`, e);
  } finally {
    clearTimeout(responseTimer);
  }
  if (!response.ok) throw new AppError('site-file-missing', `${url}: ${response.status}`, undefined, response.status);
  return response;
}

export async function fetchSiteJson<T>(url: string | URL, isExpected: Guard<T>): Promise<T> {
  const response = await fetchSiteFile(url);
  let value: unknown;
  try {
    value = await response.json();
  } catch (e) {
    throw new AppError(failureKind(), `${url} is no JSON`, e);
  }
  if (!isExpected(value)) throw new AppError('site-file-missing', `${url} is not what was expected`);
  return value;
}
