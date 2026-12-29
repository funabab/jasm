import type { LetterAnswer, LetterJob } from '../messages.ts';
import { LetterTyping } from '../player/letter-typing.ts';

let openedTyping: LetterTyping | null = null;
let isStopped = false;
let lastJob = Promise.resolve();

const answer = (message: LetterAnswer) => postMessage(message);
const letMessagesIn = () => new Promise((resolve) => setTimeout(resolve));

async function look(
  typing: LetterTyping,
  { snapshot, clock }: Extract<LetterJob, { type: 'look' }>,
): Promise<boolean | null> {
  const check = typing.look(snapshot, clock);
  let hasSaidLearning = false;
  for (;;) {
    const step = check.next();
    if (step.done) return step.value;
    if (typing.isLearning && !hasSaidLearning) {
      hasSaidLearning = true;
      answer({ type: 'learning' });
    }
    await letMessagesIn();
    if (isStopped && !typing.isLearning) return null;
  }
}

async function handle(job: LetterJob): Promise<void> {
  if (job.type === 'start') {
    if (!job.core) throw new Error('the emulator is not here yet');
    openedTyping = new LetterTyping(job.core);
  } else if (job.type === 'look' && openedTyping) {
    const takesLetters = await look(openedTyping, job);
    answer({ type: 'looked', takesLetters, habits: openedTyping.habits });
  }
}

onmessage = ({ data }: MessageEvent<LetterJob>) => {
  isStopped = data.type === 'stop';
  if (isStopped) return;
  lastJob = lastJob
    .then(() => handle(data))
    .catch((e: unknown) => {
      console.error(e);
      answer({ type: 'failed' });
    });
};
