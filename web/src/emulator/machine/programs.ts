import { probeJar } from './machine.ts';

export interface Program {
  number: number;
  description: string;
}

export function programsIn(jar: ArrayBuffer, attributes: string): Program[] {
  const programByClass = new Map<string, Program>();
  const lines = `${attributes}\n${probeJar(jar).manifest}`.matchAll(/^MIDlet-(\d+):[ \t]*(.+?)\s*$/gm);
  for (const [, number = '', description = ''] of lines) {
    const className = (description.split(',').at(-1) ?? '').trim();
    if (!programByClass.has(className)) programByClass.set(className, { number: +number, description });
  }
  return [...programByClass.values()].sort((a, b) => a.number - b.number);
}

export const withProgramFirst = (attributes: string, { description }: Program): string =>
  `${attributes}\nMIDlet-1: ${description}\n`;
