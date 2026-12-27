import type { PageMessages, WorkerAnswer, WorkerAnswers } from '../messages.ts';

export function sendToPage<K extends keyof PageMessages>(
  type: K,
  content: PageMessages[K],
  transfer: Transferable[] = [],
): void {
  postMessage({ type, ...content }, { transfer });
}

export function sendAnswer<K extends keyof WorkerAnswers>(
  to: K,
  id: number,
  value?: WorkerAnswers[K],
  transfer: Transferable[] = [],
): void {
  const answer: WorkerAnswer | object = { type: 'answer', to, id, value };
  postMessage(answer, { transfer });
}
