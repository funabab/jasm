import { defineComponent, h, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { JasmPlayer as Player, PlayerEvents, PlayerOptions } from '../index.ts';
import { mountPlayer } from './mounted-player.ts';
import { OPTION_NAMES, pickOptions } from './option-names.ts';

type VueEvents = {
  ready: (player: Player) => void;
  state: (state: PlayerEvents['state']) => void;
  error: (error: PlayerEvents['error']) => void;
  settings: (settings: PlayerEvents['settings']) => void;
  moment: (moment: PlayerEvents['moment']) => void;
  save: () => void;
  link: (address: string) => void;
  fps: (fps: number) => void;
};

const readAttributeAsBoolean = (options: PlayerOptions): PlayerOptions =>
  Object.fromEntries(
    Object.entries(options).map(([name, value]) => [name, value === '' && name !== 'title' ? true : value]),
  );

export const JasmPlayer = defineComponent<PlayerOptions, VueEvents>(
  (props, { emit, expose }) => {
    const holder = ref<HTMLElement>();
    let player: Player | undefined;
    const options = () => readAttributeAsBoolean(pickOptions(props));
    onMounted(() => {
      if (!holder.value) return;
      player = mountPlayer(holder.value, options(), () => ({
        onReady: (mounted) => emit('ready', mounted),
        onState: (state) => emit('state', state),
        onError: (error) => emit('error', error),
        onSettings: (settings) => emit('settings', settings),
        onMoment: (moment) => emit('moment', moment),
        onSave: () => emit('save'),
        onLink: (address) => emit('link', address),
        onFps: (fps) => emit('fps', fps),
      }));
    });
    watch(options, (changed) => player?.update(changed));
    onBeforeUnmount(() => {
      void player?.close();
    });
    expose({ player: () => player });
    return () => h('div', { ref: holder });
  },
  {
    name: 'JasmPlayer',
    props: [...OPTION_NAMES],
    emits: ['ready', 'state', 'error', 'settings', 'moment', 'save', 'link', 'fps'],
  },
);
