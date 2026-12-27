export type ControllerBrand = 'PlayStation' | 'Nintendo' | 'Xbox' | 'Controller';
type Direction = 'up' | 'down' | 'left' | 'right';
type Side = 'l' | 'r';
type InputListener = (input: string, down: boolean, gamepad: Gamepad, isRepeat?: boolean) => void;
type ControllerListener = (gamepad: Gamepad | undefined) => void;

const XBOX_BUTTONS = 'A B X Y LB RB LT RT View Menu LS RS Up Down Left Right Guide'.split(' ');
const PLAYSTATION_BUTTONS = '✕ ○ □ △ L1 R1 L2 R2 Create Options L3 R3 Up Down Left Right PS Touchpad'.split(' ');
const NINTENDO_BUTTONS = 'B A Y X L R ZL ZR − + LS RS Up Down Left Right Home'.split(' ');

const EIGHT_DIRECTIONS_CLOCKWISE_FROM_RIGHT: Direction[][] = [
  ['right'],
  ['down', 'right'],
  ['down'],
  ['down', 'left'],
  ['left'],
  ['up', 'left'],
  ['up'],
  ['up', 'right'],
];
const CROSS_BUTTONS: Record<Direction, string> = { up: 'b12', down: 'b13', left: 'b14', right: 'b15' };

const ANALOG_BUTTON_THRESHOLD = 0.35;
const EXTRA_AXIS_THRESHOLD = 0.6;
const HAT_SWITCH_AXIS = 9;
const REPEATING_INPUT = /^b1[2-5]$|^[lr]-/;
const REPEAT_DELAY_MS = 420;
const REPEAT_INTERVAL_MS = 110;
const HELD_STICK_SHARE_OF_DEAD_ZONE = 0.7;
const DIRECTION_CHANGE_THRESHOLD = 0.6;
const MAX_RUMBLE_MS = 1500;

export const isDualShock4 = (id: string): boolean => /dualshock|05c4|09cc/i.test(id);

export function controllerBrand(id = ''): ControllerBrand {
  if (/054c|playstation|dual(sense|shock)|^wireless controller/i.test(id)) return 'PlayStation';
  if (/057e|joy-?con|switch|pro controller/i.test(id)) return 'Nintendo';
  if (/045e|xbox|xinput/i.test(id)) return 'Xbox';
  return 'Controller';
}

export function inputName(input: string, controllerId = ''): string {
  if (input === 'b8' && isDualShock4(controllerId)) return 'Share';
  if (/^b\d+$/.test(input)) {
    const button = +input.slice(1);
    const brand = controllerBrand(controllerId);
    const names =
      brand === 'PlayStation' ? PLAYSTATION_BUTTONS : brand === 'Nintendo' ? NINTENDO_BUTTONS : XBOX_BUTTONS;
    return names[button] ?? `Button ${button + 1}`;
  }
  const stick = /^([lr])-(\w+)$/.exec(input);
  if (stick) return `${stick[1] === 'l' ? 'Left' : 'Right'} stick ${stick[2]}`;
  return input.replace(/^a(\d+)([+-])$/, (_, axis: string, sign: string) => `Axis ${+axis + 1}${sign}`);
}

export class Gamepads {
  deadZone = 0.35;
  hasDiagonals: Record<Side, boolean> = { l: true, r: true };
  readonly heldSince = new Map<string, number>();
  private readonly onInput: InputListener;
  private readonly onControllerChange: ControllerListener | undefined;
  private readonly pressedByGamepad = new Map<number, Set<string>>();
  private readonly stickDirections = new Map<string, number>();
  private readonly nextRepeatAt = new Map<string, number>();
  private lastUsed: Gamepad | undefined;
  private isPolling = false;

  constructor(onInput: InputListener, onControllerChange?: ControllerListener) {
    this.onInput = onInput;
    this.onControllerChange = onControllerChange;
    addEventListener('gamepadconnected', () => {
      this.startPolling();
      this.reportController();
    });
    addEventListener('gamepaddisconnected', (e) => {
      this.releaseAllOf(e.gamepad.index);
      this.reportController();
    });
    if (this.connected().length) {
      this.startPolling();
      queueMicrotask(() => this.reportController());
    }
  }

  rumble(ms: number, strength = 1): void {
    const { lastUsed } = this;
    const gamepad = lastUsed && this.connected().find(({ index }) => index === lastUsed.index);
    gamepad?.vibrationActuator
      ?.playEffect?.('dual-rumble', {
        duration: Math.min(ms, MAX_RUMBLE_MS),
        strongMagnitude: 0.75 * strength,
        weakMagnitude: 0.55 * strength,
      })
      ?.catch?.(() => {});
  }

  private startPolling() {
    if (this.isPolling) return;
    this.isPolling = true;
    const loop = () => {
      if (this.connected().length) {
        this.poll();
        requestAnimationFrame(loop);
      } else this.isPolling = false;
    };
    requestAnimationFrame(loop);
  }

  private connected() {
    return [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g?.connected);
  }

  private reportController() {
    const connected = this.connected();
    this.onControllerChange?.(connected.find(({ index }) => index === this.lastUsed?.index) ?? connected[0]);
  }

  private releaseAllOf(gamepadIndex: number) {
    const { lastUsed } = this;
    const pressed = this.pressedByGamepad.get(gamepadIndex) ?? [];
    this.pressedByGamepad.delete(gamepadIndex);
    for (const input of pressed) this.heldSince.delete(input);
    if (lastUsed) for (const input of pressed) this.onInput(input, false, lastUsed);
  }

  private poll() {
    const changes: Parameters<InputListener>[] = [];
    for (const gamepad of this.connected()) {
      const pressed = this.readInputs(gamepad);
      const wasPressed = this.pressedByGamepad.get(gamepad.index) ?? new Set<string>();
      this.pressedByGamepad.set(gamepad.index, pressed);
      if (pressed.size && this.lastUsed?.index !== gamepad.index) {
        this.lastUsed = gamepad;
        this.reportController();
      }
      for (const input of wasPressed)
        if (!pressed.has(input)) {
          this.heldSince.delete(input);
          changes.push([input, false, gamepad]);
        }
      const now = performance.now();
      for (const input of pressed) {
        if (!wasPressed.has(input)) {
          this.heldSince.set(input, now);
          this.nextRepeatAt.set(input, now + REPEAT_DELAY_MS);
          changes.push([input, true, gamepad]);
        } else if (REPEATING_INPUT.test(input) && now >= (this.nextRepeatAt.get(input) ?? Infinity)) {
          this.nextRepeatAt.set(input, now + REPEAT_INTERVAL_MS);
          changes.push([input, true, gamepad, true]);
        }
      }
    }
    for (const change of changes) this.onInput(...change);
  }

  private readInputs(gamepad: Gamepad) {
    const { axes, buttons } = gamepad;
    const pressed = new Set<string>();
    buttons.forEach((button, i) => {
      if (button.pressed || button.value > ANALOG_BUTTON_THRESHOLD) pressed.add('b' + i);
    });
    this.readStick(pressed, gamepad, 'l', axes[0] ?? 0, axes[1] ?? 0);
    if (gamepad.mapping === 'standard') this.readStick(pressed, gamepad, 'r', axes[2] ?? 0, axes[3] ?? 0);
    else this.readExtraAxes(pressed, axes);
    return pressed;
  }

  private readExtraAxes(pressed: Set<string>, axes: readonly number[]) {
    for (let i = 2; i < axes.length; i++) {
      const value = axes[i] ?? 0;
      const isResting = Math.abs(value) >= 1;
      if (i === HAT_SWITCH_AXIS) {
        const isPushed = value >= -1.01 && value <= 1.01;
        if (isPushed) this.addDirections(pressed, (Math.round((value + 1) * 3.5) + 6) % 8, CROSS_BUTTONS);
      } else if (Math.abs(value) > EXTRA_AXIS_THRESHOLD && !isResting) pressed.add(`a${i}${value > 0 ? '+' : '-'}`);
    }
  }

  private readStick(pressed: Set<string>, gamepad: Gamepad, side: Side, x: number, y: number) {
    const stick = gamepad.index + side;
    const previous = this.stickDirections.get(stick);
    const threshold = previous === undefined ? this.deadZone : this.deadZone * HELD_STICK_SHARE_OF_DEAD_ZONE;
    if (Math.hypot(x, y) < threshold) {
      this.stickDirections.delete(stick);
      return;
    }
    const directionCount = this.hasDiagonals[side] ? 8 : 4;
    const angle = (Math.atan2(y, x) / (2 * Math.PI)) * directionCount;
    let direction = ((Math.round(angle) % directionCount) + directionCount) % directionCount;
    if (previous !== undefined && direction !== previous) {
      const difference = Math.abs(angle - previous) % directionCount;
      const isNearBoundary = Math.min(difference, directionCount - difference) < DIRECTION_CHANGE_THRESHOLD;
      if (isNearBoundary) direction = previous;
    }
    this.stickDirections.set(stick, direction);
    this.addDirections(pressed, this.hasDiagonals[side] ? direction : direction * 2, {
      up: side + '-up',
      down: side + '-down',
      left: side + '-left',
      right: side + '-right',
    });
  }

  private addDirections(pressed: Set<string>, eighth: number, inputs: Record<Direction, string>) {
    for (const direction of EIGHT_DIRECTIONS_CLOCKWISE_FROM_RIGHT[eighth] ?? []) pressed.add(inputs[direction]);
  }
}
