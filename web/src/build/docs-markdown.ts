import { defineMdastPlugin } from 'satteri';
import type { MdastPluginDefinition } from 'satteri';

const TAB_NAME = /^tab="([^"]+)"$/;
const COLOURED_AS: Record<string, string> = { vue: 'markup', svelte: 'markup', html: 'markup', sh: 'bash' };

export const codeTabs: MdastPluginDefinition = defineMdastPlugin({
  name: 'code-tabs',
  code(node, context) {
    const tab = TAB_NAME.exec(node.meta ?? '')?.[1];
    const lang = COLOURED_AS[node.lang ?? ''] ?? node.lang;
    if (!tab && lang === node.lang) return;
    const code = { type: 'code' as const, lang, meta: null, value: node.value };
    if (!tab) context.replaceNode(node, code);
    else
      context.replaceNode(node, [
        { type: 'html', value: `<figure data-tab="${tab}">` },
        code,
        { type: 'html', value: '</figure>' },
      ]);
  },
});
