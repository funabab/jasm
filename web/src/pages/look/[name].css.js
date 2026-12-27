import { styles, name } from '../../look.js';
export const getStaticPaths = () => [{ params: { name } }];
export const GET = () => new Response(styles, { headers: { 'content-type': 'text/css' } });
