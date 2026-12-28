import { Gamepads } from '../../../web/src/emulator/player/gamepads.ts';
import { followInputDevice, markControllerInUse } from '../../../web/src/shared/focus-navigation.ts';

export interface ControllerUser {
  handleInput(input: string, isDown: boolean, heldSince: ReadonlyMap<string, number>, isRepeated: boolean): void;
  handleChange(): void;
  tuneSticks(gamepads: Gamepads): void;
}

const users = new Set<ControllerUser>();
let gamepads: Gamepads | null = null;
let activeUser: ControllerUser | null = null;
let connected: Gamepad | undefined;

export const connectedController = (): Gamepad | undefined => connected;

export function joinControllers(user: ControllerUser): () => void {
  if (!gamepads) {
    followInputDevice();
    gamepads = new Gamepads(
      (input, isDown, _, isRepeated = false) => {
        if (isDown) markControllerInUse();
        const receiver = activeUser ?? (users.size === 1 ? [...users][0] : undefined);
        if (gamepads) receiver?.handleInput(input, isDown, gamepads.heldSince, isRepeated);
      },
      (gamepad) => {
        if (gamepad?.id === connected?.id) return;
        connected = gamepad;
        for (const each of users) each.handleChange();
      },
    );
  }
  users.add(user);
  return () => {
    users.delete(user);
    if (activeUser === user) activeUser = null;
  };
}

export function giveControllersTo(user: ControllerUser): void {
  activeUser = user;
  if (gamepads) user.tuneSticks(gamepads);
}

export const tuneSticksFor = (user: ControllerUser): void => {
  if (gamepads && (activeUser === user || users.size === 1)) user.tuneSticks(gamepads);
};

export const rumble = (user: ControllerUser, ms: number): void => {
  if (activeUser === user || users.size === 1) gamepads?.rumble(ms);
};
