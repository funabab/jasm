---
title: Angular
description: The JasmPlayer component for Angular 20 and later, and the files its build has to copy.
---

```ts
import { Component } from '@angular/core';
import { JasmPlayer } from 'jasm-player/angular';

@Component({
  selector: 'app-game',
  imports: [JasmPlayer],
  template: `<jasm-player jar="/games/my-game.jar" title="My Game" (stateChange)="log($event)" />`,
})
export class Game {
  log = (state: string) => console.log(state);
}
```

Needs Angular 20 or later, and its files [copied by the build](../installation/#angular).

## Inputs

Every [option](../options/) is an input. Those that are not text are bound: `[autoplay]="true"`, `[storage]="storage"`.

## Outputs

| Output | Event | Emits |
| --- | --- | --- |
| `ready` | | the [player](../player/), once |
| `stateChange` | `state` | the state |
| `failed` | `error` | a `JasmError` |
| `settingsChange` | `settings` | all settings |
| `momentSaved` | `moment` | the saved moment |
| `saved` | `save` | nothing |
| `linkWanted` | `link` | an address |
| `fps` | `fps` | a number |

[Events](../events/) says when each one comes.

## Methods

```ts
import { Component } from '@angular/core';
import { browserStorage, type JasmPlayer as Player } from 'jasm-player';
import { JasmPlayer } from 'jasm-player/angular';

@Component({
  selector: 'app-game',
  imports: [JasmPlayer],
  template: `
    <jasm-player jar="/games/my-game.jar" [storage]="storage" (ready)="player = $event" />
    <button (click)="player?.restart()">Start over</button>
  `,
})
export class Game {
  storage = browserStorage();
  player?: Player;
}
```
