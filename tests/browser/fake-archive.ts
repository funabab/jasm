import type { BrowserContext, Route } from 'playwright-core';
import { isRecord } from '../../web/src/shared/guards.ts';
import { otherRedRoute, otherRedRouteFingerprint, redRoute, redRouteFingerprint } from './test-files.ts';

interface ArchiveAnswer {
  status?: number;
  body: string | Buffer;
}

const ANSWER_DELAY_MS = 100;
const LISTS_OF_GAMES = /\/(catalog\/\w+\/\d+|showcase\.[\w-]+)\.json$/;
const PAGE_OF_THE_LIST = /\/\d+\.json$/;

export class FakeArchive {
  isOffline = false;
  answer: ArchiveAnswer | null = null;
  adultGame: string | null = null;
  gameWithAnotherFile: string | null = null;
  requestedFiles: string[] = [];
  readonly #requestedLists = new Set<string>();
  readonly #urlsOfOtherRedRoute = new Set<unknown>();
  #isReleased: Promise<void> | null = null;

  get listPagesRequested(): number {
    return [...this.#requestedLists].filter((url) => PAGE_OF_THE_LIST.test(url)).length;
  }

  holdAnswers(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.#isReleased = promise;
    return resolve;
  }

  answerAgain(): void {
    this.#isReleased = null;
  }

  async standIn(context: BrowserContext): Promise<void> {
    await context.route(LISTS_OF_GAMES, (route) =>
      this.isOffline ? route.abort('internetdisconnected') : this.#answerWithList(route).catch(() => {}),
    );
    await context.route('https://archive.org/**', (route) => this.#answerWithGame(route));
  }

  async #answerWithList(route: Route): Promise<void> {
    const response = await route.fetch();
    const games: unknown = await response.json();
    this.#requestedLists.add(route.request().url());
    this.#replaceFingerprints(games);
    await route.fulfill({ response, json: games });
  }

  async #answerWithGame(route: Route): Promise<void> {
    const url = route.request().url();
    this.requestedFiles.push(decodeURIComponent(url));
    if (this.isOffline) return route.abort('internetdisconnected');
    await new Promise((resolve) => setTimeout(resolve, ANSWER_DELAY_MS));
    await this.#isReleased;
    const headers = { 'access-control-allow-origin': '*' };
    if (this.answer) return route.fulfill({ headers, contentType: 'text/html', ...this.answer });
    return route.fulfill({ headers, body: this.#urlsOfOtherRedRoute.has(url) ? otherRedRoute : redRoute });
  }

  #replaceFingerprints(games: unknown): void {
    if (!Array.isArray(games)) return;
    for (const game of games.filter(isRecord)) {
      this.#replaceFingerprint(game, game.slug === this.gameWithAnotherFile);
      if (game.slug === this.adultGame) game.adult = true;
      for (const edition of Object.values(isRecord(game.in) ? game.in : {}))
        if (isRecord(edition)) this.#replaceFingerprint(edition, true);
    }
  }

  #replaceFingerprint(edition: Record<string, unknown>, isOther: boolean): void {
    edition.size = isOther ? otherRedRoute.length : redRoute.length;
    edition.sum = isOther ? otherRedRouteFingerprint : redRouteFingerprint;
    if (isOther) this.#urlsOfOtherRedRoute.add(edition.file);
  }
}
