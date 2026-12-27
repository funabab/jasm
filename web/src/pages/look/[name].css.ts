import { playerCss, playerCssName } from '../../build/player-styles.ts';

export const getStaticPaths = () => [{ params: { name: playerCssName } }];

export const GET = () => new Response(playerCss, { headers: { 'content-type': 'text/css' } });
