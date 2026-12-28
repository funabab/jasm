import type { PlayerSettings } from '../../types.ts';
import type { Keeper } from '../keeper.ts';
import { changedSettings, DEFAULT_SETTINGS, isSetting, pickSettings, validSettings } from './values.ts';
import type { Setting } from './values.ts';

export class SettingChoices {
  current: Readonly<PlayerSettings>;
  private preset: Partial<PlayerSettings>;
  private chosen: Partial<PlayerSettings> = {};

  constructor(preset: Partial<PlayerSettings> = {}) {
    this.preset = validSettings(preset);
    this.current = { ...DEFAULT_SETTINGS, ...this.preset };
  }

  async loadFor(gameId: string, keeper: Keeper): Promise<Setting[]> {
    const { shared, own } = await keeper.loadSettings(gameId);
    this.chosen = { ...shared, ...pickSettings(this.chosen, false), ...own };
    return this.combine();
  }

  forgetGame(): Setting[] {
    this.chosen = pickSettings(this.chosen, false);
    return this.combine();
  }

  choose(changes: Partial<PlayerSettings>): Setting[] {
    this.chosen = { ...this.chosen, ...validSettings(changes) };
    return this.combine();
  }

  changePreset(preset: Partial<PlayerSettings>): Setting[] {
    const valid = validSettings(preset);
    const changed = changedSettings({ ...DEFAULT_SETTINGS, ...this.preset }, { ...DEFAULT_SETTINGS, ...valid });
    this.preset = valid;
    for (const name of changed) delete this.chosen[name];
    return this.combine();
  }

  async save(gameId: string | null, changed: readonly Setting[], keeper: Keeper): Promise<void> {
    const { chosen } = this;
    const changes = Object.fromEntries(
      Object.entries(chosen).filter(([name]) => isSetting(name) && changed.includes(name)),
    );
    const shared = pickSettings(changes, false);
    const own = pickSettings(changes, true);
    const writes: Promise<void>[] = [];
    if (Object.keys(shared).length) writes.push(keeper.changeSettings(null, shared));
    if (gameId && Object.keys(own).length) writes.push(keeper.changeSettings(gameId, own));
    await Promise.all(writes);
  }

  private combine(): Setting[] {
    const before = this.current;
    this.current = { ...DEFAULT_SETTINGS, ...this.preset, ...this.chosen };
    return changedSettings(before, this.current);
  }
}
