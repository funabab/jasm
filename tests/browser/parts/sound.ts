import type { Page } from 'playwright-core';
import { must } from '../../../tools/lib/args.ts';
import type { Guard } from '../../../web/src/shared/guards.ts';
import { isBoolean, isNumber, isString, listOf, recordOf } from '../../../web/src/shared/guards.ts';
import { WIDE } from '../browsers.ts';
import { PATIENCE_MS, site } from '../options.ts';
import { part } from '../runner.ts';

type Point = [x: number, y: number];
interface SoundReport {
  audioState?: string;
  isHeard?: boolean;
  buttonLabel?: string;
  buttonCentre?: Point;
  isPlaying?: boolean;
  goesOnWhereLeft?: boolean;
}

const REPORT_MARK = 'sound report ';
const SILENCE_MS = 700;

const areNumbers = listOf(isNumber);
const isPoint: Guard<Point> = (v): v is Point => areNumbers(v) && v.length === 2;
const isSoundReport = recordOf<SoundReport>(
  {},
  {
    audioState: isString,
    isHeard: isBoolean,
    buttonLabel: isString,
    buttonCentre: isPoint,
    isPlaying: isBoolean,
    goesOnWhereLeft: isBoolean,
  },
);

const reportSound = (page: Page) =>
  page.addInitScript((mark) => {
    let listener: AnalyserNode | undefined;
    AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
      apply(connect, from: AudioNode, args: unknown[]) {
        if (args[0] instanceof AudioDestinationNode && !listener) {
          listener = from.context.createAnalyser();
          Reflect.apply(connect, from, [listener]);
        }
        const result: unknown = Reflect.apply(connect, from, args);
        return result;
      },
    });
    setInterval(() => {
      const button = document.querySelector('#loud');
      const box = button?.getBoundingClientRect();
      const wave = new Float32Array(2048);
      listener?.getFloatTimeDomainData(wave);
      const report = {
        audioState: listener?.context.state,
        isHeard: Math.max(...wave) > 0.001,
        buttonLabel: button?.getAttribute('aria-label'),
        buttonCentre: box && [box.x + box.width / 2, box.y + box.height / 2],
        isPlaying: document.querySelector('#play.shown #wait.gone') !== null,
        goesOnWhereLeft: /left off/.test(document.querySelector('.sill-mark')?.textContent ?? ''),
      };
      console.log(mark + JSON.stringify(report));
    }, 100);
  }, REPORT_MARK);

function followReports(page: Page): { now: SoundReport } {
  const latest: { now: SoundReport } = { now: {} };
  page.on('console', (message) => {
    if (!message.text().startsWith(REPORT_MARK)) return;
    const report: unknown = JSON.parse(message.text().slice(REPORT_MARK.length));
    if (isSoundReport(report)) latest.now = report;
  });
  return latest;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const soundParts = [
  part('sound', WIDE, async (visitor, check, context) => {
    await visitor.openGame('zuma');
    await visitor.leaveGame();
    await visitor.close();

    const waysToStartIt: [name: string, act: (page: Page, latest: { now: SoundReport }) => Promise<void>][] = [
      ['a key', (page) => page.keyboard.press('ArrowLeft')],
      ['the key M', (page) => page.keyboard.press('m')],
      [
        'the button for it',
        async (page, latest) => {
          await page.mouse.move(700, 20);
          await sleep(500);
          await page.mouse.click(...must(latest.now.buttonCentre, 'the button for the sound'));
        },
      ],
    ];
    for (const [name, act] of waysToStartIt) {
      const page = await context.newPage();
      await reportSound(page);
      const latest = followReports(page);
      const becomes = async (isSo: (report: SoundReport) => unknown): Promise<boolean> => {
        const end = Date.now() + PATIENCE_MS;
        while (!isSo(latest.now)) {
          if (Date.now() > end) {
            console.log(latest.now);
            return false;
          }
          await sleep(100);
        }
        return true;
      };
      await page.goto(`${site}/play/zuma/`);
      const startsSilent = await becomes(
        (report) =>
          report.isPlaying &&
          report.goesOnWhereLeft &&
          report.audioState === 'suspended' &&
          report.buttonLabel === 'Sound on',
      );
      await sleep(SILENCE_MS);
      const staysSilent = latest.now.audioState === 'suspended';
      await act(page, latest);
      check(
        `a game that starts by itself is silent, and ${name} starts its sound`,
        startsSilent &&
          staysSilent &&
          (await becomes(
            (report) => report.audioState === 'running' && report.buttonLabel === 'Mute' && report.isHeard,
          )),
      );
      await page.close();
    }
  }),
];
