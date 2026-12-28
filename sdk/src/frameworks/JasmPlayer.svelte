<script lang="ts">
  import { untrack } from 'svelte';
  import type { JasmPlayer, PlayerOptions } from '../index.ts';
  import { mountPlayer } from './mounted-player.ts';
  import type { PlayerListeners } from './mounted-player.ts';
  import { pickOptions } from './option-names.ts';

  let {
    class: className = undefined,
    style = undefined,
    ...props
  }: PlayerOptions & PlayerListeners & { class?: string; style?: string } = $props();
  let holder: HTMLElement;
  let player: JasmPlayer | undefined;

  $effect(() => {
    const mounted = untrack(() => mountPlayer(holder, pickOptions(props), () => props));
    player = mounted;
    return () => {
      player = undefined;
      void mounted.close();
    };
  });
  $effect(() => {
    player?.update(pickOptions(props));
  });
</script>

<div bind:this={holder} class={className} {style}></div>
