import { createHash } from 'node:crypto';
import playerCss from '../player/player.css?inline';

export { playerCss };
export const playerCssName = createHash('sha256').update(playerCss).digest('hex').slice(0, 10);
