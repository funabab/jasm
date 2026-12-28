import { createElement, useEffect, useRef } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import type { JasmPlayer as Player, PlayerOptions } from '../index.ts';
import { mountPlayer } from './mounted-player.ts';
import type { PlayerListeners } from './mounted-player.ts';
import { pickOptions } from './option-names.ts';

export interface JasmPlayerProps extends PlayerOptions, PlayerListeners {
  className?: string;
  style?: CSSProperties;
}

export function JasmPlayer(props: JasmPlayerProps): ReactElement {
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const player = useRef<Player | null>(null);
  useEffect(() => {
    latest.current = props;
    player.current?.update(pickOptions(props));
  });
  useEffect(() => {
    if (!holder.current) return undefined;
    const mounted = mountPlayer(holder.current, pickOptions(latest.current), () => latest.current);
    player.current = mounted;
    return () => {
      player.current = null;
      void mounted.close();
    };
  }, []);
  return createElement('div', { ref: holder, className: props.className, style: props.style });
}
