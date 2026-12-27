// The player's styles as one file for the pages of the games. (Astro writes styles into the pages, which is
// best for two pages and not for thousands.) Its name is its fingerprint, so it never changes.
import { createHash } from 'node:crypto';
import css from '../player/player.css?inline';
export const styles = css;
export const name = createHash('sha256').update(css).digest('hex').slice(0, 10);
