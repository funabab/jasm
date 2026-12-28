import { defineElement, setFilesFolder } from './index.ts';

export * from './index.ts';

function filesOf(script: string): URL {
  const address = new URL(script);
  const isAddressOfPackage = !address.pathname.endsWith('.js');
  if (isAddressOfPackage) address.pathname = `${address.pathname.replace(/\/$/, '')}/dist/`;
  return new URL('./files/', address);
}

const script = document.currentScript;
if (script instanceof HTMLScriptElement && script.src) setFilesFolder(filesOf(script.src));
defineElement();
