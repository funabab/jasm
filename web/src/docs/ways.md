<div class="tabs">

```js tab="Package"
import { createPlayer } from 'jasm-player';

createPlayer('#game', {
  jar: '/games/my-game.jar',
  title: 'My Game',
});
```

```jsx tab="React"
import { JasmPlayer } from 'jasm-player/react';

export function Game() {
  return <JasmPlayer jar="/games/my-game.jar" />;
}
```

```html tab="HTML"
<script src="https://cdn.jsdelivr.net/npm/jasm-player@0.1.0"></script>

<jasm-player jar="/games/my-game.jar"></jasm-player>
```

```html tab="Iframe"
<iframe
  src="https://jasmplayer.devfunsho.me/embed/v1/?jar=/games/my-game.jar"
  allow="autoplay; fullscreen; gamepad"
  title="My Game"
></iframe>
```

```sh tab="Terminal"
npx jasm-player my-game.jar
```

</div>
