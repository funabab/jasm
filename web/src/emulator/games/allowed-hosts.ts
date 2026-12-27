export const ALLOWED_HOSTS = ['archive.org'];

function httpsHost(address: string): string | undefined {
  try {
    const url = new URL(address);
    const isPlainHttps = url.protocol === 'https:' && !url.port && !url.username;
    return isPlainHttps ? url.hostname : undefined;
  } catch {
    return undefined;
  }
}

export const isAllowedUrl = (url: string): boolean => {
  const host = httpsHost(url);
  return host !== undefined && ALLOWED_HOSTS.includes(host);
};

export const isAllowedResponseUrl = (url: string): boolean => {
  const host = httpsHost(url);
  return ALLOWED_HOSTS.some((allowed) => host === allowed || host?.endsWith('.' + allowed));
};

export const CSP_CONNECT_SOURCES = ALLOWED_HOSTS.flatMap((host) => [`https://${host}`, `https://*.${host}`]);
