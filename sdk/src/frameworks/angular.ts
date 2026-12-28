import { afterNextRender, Component, computed, effect, ElementRef, inject, input, output } from '@angular/core';
import type { OnDestroy } from '@angular/core';
import type { JasmPlayer as Player, PlayerEvents, PlayerOptions } from '../index.ts';
import { mountPlayer } from './mounted-player.ts';
import { pickOptions } from './option-names.ts';

@Component({ selector: 'jasm-player', template: '', styles: ':host { display: block; }' })
export class JasmPlayer implements OnDestroy {
  readonly jar = input<PlayerOptions['jar']>();
  readonly title = input<PlayerOptions['title']>();
  readonly gameId = input<PlayerOptions['gameId']>();
  readonly descriptor = input<PlayerOptions['descriptor']>();
  readonly poster = input<PlayerOptions['poster']>();
  readonly autoplay = input<PlayerOptions['autoplay']>();
  readonly controls = input<PlayerOptions['controls']>();
  readonly layout = input<PlayerOptions['layout']>();
  readonly drop = input<PlayerOptions['drop']>();
  readonly storage = input<PlayerOptions['storage']>();
  readonly settings = input<PlayerOptions['settings']>();
  readonly allow = input<PlayerOptions['allow']>();
  readonly language = input<PlayerOptions['language']>();
  readonly styles = input<PlayerOptions['styles']>();

  readonly ready = output<Player>();
  readonly stateChange = output<PlayerEvents['state']>();
  readonly failed = output<PlayerEvents['error']>();
  readonly settingsChange = output<PlayerEvents['settings']>();
  readonly momentSaved = output<PlayerEvents['moment']>();
  readonly saved = output<void>();
  readonly linkWanted = output<string>();
  readonly fps = output<number>();

  private readonly holder = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private player: Player | undefined;
  private readonly options = computed(() =>
    pickOptions({
      jar: this.jar(),
      title: this.title(),
      gameId: this.gameId(),
      descriptor: this.descriptor(),
      poster: this.poster(),
      autoplay: this.autoplay(),
      controls: this.controls(),
      layout: this.layout(),
      drop: this.drop(),
      storage: this.storage(),
      settings: this.settings(),
      allow: this.allow(),
      language: this.language(),
      styles: this.styles(),
    }),
  );

  constructor() {
    afterNextRender({
      write: () => {
        this.player = mountPlayer(this.holder, this.options(), () => ({
          onReady: (player) => this.ready.emit(player),
          onState: (state) => this.stateChange.emit(state),
          onError: (error) => this.failed.emit(error),
          onSettings: (settings) => this.settingsChange.emit(settings),
          onMoment: (moment) => this.momentSaved.emit(moment),
          onSave: () => this.saved.emit(),
          onLink: (address) => this.linkWanted.emit(address),
          onFps: (fps) => this.fps.emit(fps),
        }));
      },
    });
    effect(() => this.player?.update(this.options()));
  }

  ngOnDestroy(): void {
    void this.player?.close();
  }
}
