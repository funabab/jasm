// The list of games in parts; see src/list.js.
import { files, index } from '../../../list.js';

export const getStaticPaths = () =>
  Object.entries(files).map(([file, data]) => ({ params: { version: index.version, file }, props: { data } }));
export const GET = ({ props }) =>
  new Response(JSON.stringify(props.data), { headers: { 'content-type': 'application/json' } });
