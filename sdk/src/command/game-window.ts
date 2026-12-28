import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAC_NAMES = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'];
const WINDOWS_PROGRAMS = [
  'Google/Chrome/Application/chrome.exe',
  'Microsoft/Edge/Application/msedge.exe',
  'BraveSoftware/Brave-Browser/Application/brave.exe',
  'Chromium/Application/chrome.exe',
];
const LINUX_NAMES = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  'microsoft-edge',
  'microsoft-edge-stable',
  'brave-browser',
];
const WINDOW_OPTIONS = [
  '--window-size=440,700',
  '--no-first-run',
  '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required',
  '--disable-sync',
  '--disable-extensions',
  '--disable-component-update',
  '--disable-background-networking',
  '--password-store=basic',
  '--use-mock-keychain',
];
const LONGEST_END_MS = 3000;

export function listBrowsers(platform = process.platform, environment = process.env, home = os.homedir()): string[] {
  if (platform === 'darwin')
    return MAC_NAMES.flatMap((name) =>
      ['/Applications', path.join(home, 'Applications')].map(
        (folder) => `${folder}/${name}.app/Contents/MacOS/${name}`,
      ),
    );
  if (platform === 'win32') {
    const folders = [environment.ProgramFiles, environment['ProgramFiles(x86)'], environment.LOCALAPPDATA];
    return WINDOWS_PROGRAMS.flatMap((program) =>
      folders.filter((folder) => !!folder).map((folder) => `${folder}/${program}`),
    );
  }
  const folders = (environment.PATH ?? '').split(':').filter((folder) => !!folder);
  return LINUX_NAMES.flatMap((name) => folders.map((folder) => `${folder}/${name}`));
}

export const findBrowser = (): string | undefined => listBrowsers().find((file) => fs.existsSync(file));

const hasEnded = ({ exitCode, signalCode }: ChildProcess) => exitCode !== null || signalCode !== null;

export function openWindow(browser: string, address: string, onEnd: () => void): () => Promise<void> {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-player-'));
  const program = spawn(browser, [`--app=${address}`, `--user-data-dir=${profile}`, ...WINDOW_OPTIONS], {
    stdio: 'ignore',
  });
  const isEnded = new Promise<void>((resolve) => {
    program.once('exit', () => resolve());
    program.once('error', () => resolve());
  });
  void isEnded.then(onEnd);
  return async () => {
    if (program.pid && !hasEnded(program)) {
      program.kill();
      const isLate = new Promise<void>((resolve) => {
        setTimeout(resolve, LONGEST_END_MS).unref();
      });
      await Promise.race([isEnded, isLate]);
    }
    const removal = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };
    await fs.promises.rm(profile, removal).catch(() => {});
  };
}

const OPENERS: Partial<Record<NodeJS.Platform, readonly [program: string, ...options: string[]]>> = {
  darwin: ['open'],
  win32: ['rundll32', 'url.dll,FileProtocolHandler'],
};

export function openTab(address: string, onFailure: () => void): void {
  const [program, ...options] = OPENERS[process.platform] ?? ['xdg-open'];
  const opener = spawn(program, [...options, address], { stdio: 'ignore', detached: true });
  opener.once('error', onFailure);
  opener.once('exit', (code) => {
    if (code) onFailure();
  });
  opener.unref();
}
