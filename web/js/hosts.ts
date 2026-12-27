// The only other places on the web this site talks to. Games are fetched from here and from
// nowhere else: js/sources/catalog.ts asks before it fetches, and the same list is the page's
// content security policy (astro.config.mjs), so that the browser refuses the rest by itself.
export const HOSTS = ['archive.org'];

const of = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && !u.username ? u.hostname : '';
  } catch {
    return '';
  }
};
/** Whether a game may be asked for at this address. */
export const allowed = (url: string): boolean => HOSTS.includes(of(url));
/** Whether an answer from there may be used: the Archive passes requests on to its own machines, `ia800100.us.archive.org`. */
export const answers = (url: string): boolean => {
  const h = of(url);
  return HOSTS.some((x) => h === x || h.endsWith('.' + x));
};
/** The same for a content security policy. */
export const CONNECT = HOSTS.flatMap((h) => [`https://${h}`, `https://*.${h}`]);
