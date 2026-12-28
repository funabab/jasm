#!/usr/bin/env node
import fs from 'node:fs';

const address = process.argv.slice(2).find((word) => word.includes('http://'));
fs.writeFileSync(process.env.ADDRESS_FILE ?? '', address?.replace('--app=', '') ?? '');
const isWindow = address?.startsWith('--app=');
if (isWindow && !process.env.BROWSER_FAILS) setInterval(() => {}, 60_000);
