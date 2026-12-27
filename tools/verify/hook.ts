import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { inRoot, root } from '../lib/paths.ts';

const setGitOption = (name: string, value: string) => execFileSync('git', ['config', name, value], { cwd: root });

export function switchOnHook(): void {
  if (!fs.existsSync(inRoot('.git'))) return;
  const ownHooks = spawnSync('git', ['config', 'core.hooksPath'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  if (!ownHooks) setGitOption('core.hooksPath', 'tools/hooks');
  setGitOption('blame.ignoreRevsFile', '.git-blame-ignore-revs');
}
