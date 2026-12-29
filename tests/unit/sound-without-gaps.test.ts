import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { inRoot } from '../../tools/lib/paths.ts';
import { TurnClock } from '../../web/src/emulator/workers/turn-clock.ts';
import { WakeTimer } from '../../web/src/emulator/workers/wake-timer.ts';
import { WorkPacer } from '../../web/src/emulator/workers/work-pacer.ts';
import type { Guard } from '../../web/src/shared/guards.ts';
import { isRecord } from '../../web/src/shared/guards.ts';

const UNITS_PER_MS_WHEN_BUSY = 13000;
const SAMPLES_PER_BLOCK = 128;
const SAMPLES_PER_MS = 44.1;

interface TestedSpeaker {
  queue(samples: Float32Array): void;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
  targetQueued: number;
  isPlaying: boolean;
  port: { onmessage(event: { data: string }): void };
}
const isSpeaker: Guard<TestedSpeaker> = (v): v is TestedSpeaker =>
  isRecord(v) && typeof v.queue === 'function' && typeof v.process === 'function';

function openSpeaker(): TestedSpeaker {
  const speaker: unknown = vm.runInNewContext(
    `${fs.readFileSync(inRoot('web/src/emulator/audio/audio-worklet.js'), 'utf8')}; new Speaker()`,
    {
      AudioWorkletProcessor: class {
        port = {};
      },
      registerProcessor() {},
      sampleRate: 44100,
    },
  );
  if (!isSpeaker(speaker)) throw new Error('the worklet has no speaker');
  return speaker;
}

function play(speaker: TestedSpeaker, ms: number, isDelivering: boolean): void {
  for (let samples = 0; samples < ms * SAMPLES_PER_MS; samples += SAMPLES_PER_BLOCK) {
    if (isDelivering) speaker.queue(new Float32Array(2 * SAMPLES_PER_BLOCK));
    speaker.process([], [[new Float32Array(SAMPLES_PER_BLOCK), new Float32Array(SAMPLES_PER_BLOCK)]]);
  }
}

function playingSpeaker(): TestedSpeaker {
  const speaker = openSpeaker();
  speaker.queue(new Float32Array(2 * (speaker.targetQueued + SAMPLES_PER_BLOCK)));
  play(speaker, 100, true);
  assert.ok(speaker.isPlaying);
  return speaker;
}

test('a screen that loads after a calm moment does not hold up the worker', (t) => {
  let now = 0;
  let isLoading = false;
  let longestCallMs = 0;
  t.mock.method(performance, 'now', () => now);
  const machine = {
    advance(_: number, budget: number) {
      const ms = isLoading ? budget / UNITS_PER_MS_WHEN_BUSY : 0.01;
      now += ms;
      longestCallMs = Math.max(longestCallMs, ms);
      return isLoading ? 0 : 12;
    },
  };
  const pacer = new WorkPacer();
  const takeTurn = (clock: number) =>
    pacer.runUntil(machine, { from: clock, until: clock + 12, startedAt: now, speed: 1, mayUseFullCpu: false });
  for (let turn = 0; turn < 100; turn++) takeTurn(turn * 12);
  isLoading = true;
  takeTurn(1200);
  assert.ok(longestCallMs < 5, `one call took ${longestCallMs.toFixed(0)} ms`);
});

test('what a long turn did not get to play is played by the next ones', () => {
  const clock = new TurnClock();
  clock.endTurn({ startedAt: 1000, missedMs: 0, sleepMs: 12 });
  assert.equal(clock.msToPlay(1012), 12);
  clock.endTurn({ startedAt: 1012, missedMs: 30, sleepMs: 0 });
  assert.equal(clock.msToPlay(1024), 42);
});
test('a key wakes a sleeping game without a loss of time', () => {
  const clock = new TurnClock();
  clock.endTurn({ startedAt: 1000, missedMs: 0, sleepMs: 250 });
  assert.equal(clock.msToPlay(1200), 200);
});
test('a pause that nobody asked for is not caught up with', () => {
  const clock = new TurnClock();
  clock.endTurn({ startedAt: 1000, missedMs: 0, sleepMs: 12 });
  assert.equal(clock.msToPlay(9000), 92);
  clock.endTurn({ startedAt: 9000, missedMs: 5000, sleepMs: 0 });
  assert.equal(clock.msToPlay(9012), 80);
  clock.restart();
  assert.equal(clock.msToPlay(20000), 16);
});

test('the worker wakes once, and also when the display gives no pictures', async (t) => {
  let pictureCallback: (() => void) | undefined;
  Object.assign(globalThis, {
    requestAnimationFrame: (callback: () => void) => {
      pictureCallback = callback;
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'requestAnimationFrame'));
  let wakes = 0;
  const timer = new WakeTimer(() => wakes++);
  t.after(() => timer.close());
  timer.wakeAfter(2, false);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(wakes, 1);
  pictureCallback?.();
  assert.equal(wakes, 1);
});

test('the queue grows when it nearly runs dry, before anybody hears it', () => {
  const speaker = playingSpeaker();
  const before = speaker.targetQueued;
  play(speaker, before / SAMPLES_PER_MS - 10, false);
  assert.ok(speaker.isPlaying);
  play(speaker, 10, true);
  assert.ok(speaker.targetQueued > before);
});
test('the queue does not grow because a sound ends', () => {
  const speaker = playingSpeaker();
  const before = speaker.targetQueued;
  play(speaker, before / SAMPLES_PER_MS + 50, false);
  speaker.port.onmessage({ data: 'rest' });
  play(speaker, 50, false);
  speaker.queue(new Float32Array(2 * (before + SAMPLES_PER_BLOCK)));
  play(speaker, 100, true);
  assert.equal(speaker.targetQueued, before);
});
test('a queue that was needed does not shrink again', () => {
  const speaker = playingSpeaker();
  speaker.targetQueued = 6600;
  for (let second = 0; second < 90; second++) {
    play(speaker, 910, true);
    play(speaker, 90, false);
    speaker.queue(new Float32Array(2 * Math.round(90 * SAMPLES_PER_MS)));
  }
  assert.ok(speaker.isPlaying);
  assert.ok(speaker.targetQueued >= 5300, `${speaker.targetQueued}`);
});
test('a queue that nothing disturbs becomes short again', () => {
  const speaker = playingSpeaker();
  const shortest = speaker.targetQueued;
  speaker.targetQueued = 8000;
  play(speaker, 300_000, true);
  assert.equal(speaker.targetQueued, shortest);
});
