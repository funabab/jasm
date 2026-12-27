import { styles, name } from '../../build/player-styles.ts';
export const getStaticPaths = () => [{ params: { name } }];
export const GET = () => new Response(styles, { headers: { 'content-type': 'text/css' } });
