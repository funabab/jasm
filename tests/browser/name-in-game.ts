import type { Message, PageMessages, WorkerAnswer } from '../../web/src/emulator/messages.ts';

declare global {
  var nameInGame: string | undefined;
}

export const followNameInGame = (): void => {
  const requestId = -7;
  let log = '';
  let followed: Worker | undefined;
  const readAnswer = ({ data }: MessageEvent<Message<PageMessages> | WorkerAnswer>) => {
    if (data.type !== 'answer' || data.to !== 'log' || data.id !== requestId) return;
    log += data.value ?? '';
    const names = log.split('\n').filter((line) => /^(name|done)/.test(line));
    globalThis.nameInGame = names.at(-1)?.trimEnd();
  };
  setInterval(() => {
    const worker = gameWorkers.at(-1)?.worker;
    if (worker !== followed) worker?.addEventListener('message', readAnswer);
    followed = worker;
    worker?.postMessage({ type: 'log', id: requestId });
  }, 100);
};
