---
title: React
description: The JasmPlayer component for React 18 and later, with Next.
---

```jsx
import { JasmPlayer } from 'jasm-player/react';

export function Game() {
  return (
    <JasmPlayer
      jar="/games/my-game.jar"
      title="My Game"
      onState={(state) => console.log(state)}
    />
  );
}
```

Needs React 18 or later.

## Props

Every [option](../options/) is a prop. `className` and `style` go to the element around the player.

When a prop changes, the player takes over the change. Another `jar` opens that game. A new `settings` object changes only what differs from the last one, so drawing the page again does not undo what the visitor chose.

## Events

| Prop | Called with |
| --- | --- |
| `onReady` | the [player](../player/), once |
| `onState` | the state |
| `onError` | a `JasmError` |
| `onSettings` | all settings |
| `onMoment` | the saved moment |
| `onSave` | nothing |
| `onLink` | an address |
| `onFps` | a number |

[Events](../events/) says when each one comes.

## Methods

Keep the player that `onReady` gives you:

```jsx
import { useRef } from 'react';
import { JasmPlayer } from 'jasm-player/react';

export function Game() {
  const player = useRef(null);
  return (
    <>
      <JasmPlayer jar="/games/my-game.jar" onReady={(ready) => (player.current = ready)} />
      <button onClick={() => player.current?.restart()}>Start over</button>
    </>
  );
}
```

## Saves

Make the storage once, outside of the component. A new one each time the page is drawn would be another storage to the player.

```jsx
import { browserStorage } from 'jasm-player';
import { JasmPlayer } from 'jasm-player/react';

const storage = browserStorage();

export const Game = () => <JasmPlayer jar="/games/my-game.jar" storage={storage} />;
```

## Next

The component is marked as a client component. Use it in a page of the App Router as it is; the page is still drawn on the server.
