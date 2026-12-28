import { isRecord, isString } from '../../../web/src/shared/guards.ts';
import { optionsFromAttributes, PLAYER_ATTRIBUTES } from '../attribute-options.ts';
import { createPlayer } from '../create-player.ts';
import { setFilesFolder } from '../files/files-folder.ts';
import { nameWebsiteAround } from '../player/cover.ts';
import type { JasmPlayer, PlayerOptions } from '../types.ts';
import { lookFromAddress, wearLook } from './look.ts';
import { playForWebsite } from './play-for-website.ts';
import { addressOnWebsite, downloadFromWebsite, originOfWebsiteAround } from './website-around.ts';

const files = document.querySelector('script[data-files]')?.getAttribute('data-files');
if (files) setFilesFolder(files);

function optionsFromAddress(address: URLSearchParams): PlayerOptions {
  const holder = document.createElement('div');
  for (const name of PLAYER_ATTRIBUTES) {
    const value = address.get(name);
    if (value !== null) holder.setAttribute(name, value);
  }
  const { jar, poster, allow: _allow, ...options } = optionsFromAttributes(holder);
  return {
    ...options,
    layout: 'fill',
    drop: jar === undefined,
    jar: isString(jar) ? (download) => downloadFromWebsite(jar, download) : undefined,
    poster: poster && addressOnWebsite(poster, originOfWebsiteAround()).href,
  };
}

function hideWhatCannotWork({ element }: JasmPlayer) {
  if (document.fullscreenEnabled) return;
  element.querySelector('.jasm-button-full')?.remove();
}

function playByAddress(address: URLSearchParams) {
  try {
    nameWebsiteAround(new URL(originOfWebsiteAround()).hostname);
  } catch (e) {
    console.warn('jasm-player:', e);
  }
  const player = createPlayer(document.body, optionsFromAddress(address));
  wearLook(lookFromAddress(address), player.element);
  hideWhatCannotWork(player);
}

function waitForWebsite() {
  const listening = new AbortController();
  const hear = ({ source, data, ports: [port], origin }: MessageEvent<unknown>) => {
    if (source !== parent || !port || !isRecord(data) || data.jasm !== 'open') return;
    listening.abort();
    if (URL.canParse(origin)) nameWebsiteAround(new URL(origin).hostname);
    playForWebsite(port, data);
  };
  addEventListener('message', hear, { signal: listening.signal });
}

const address = new URLSearchParams(location.search);
if (parent === window) document.body.textContent = 'This player works only inside a website.';
else if (address.has('by-script')) waitForWebsite();
else playByAddress(address);
