// What the sound's own thread has at hand (AudioWorkletGlobalScope), which TypeScript has no list of.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  constructor(o?: { processorOptions?: unknown });
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  of: new (o: { processorOptions?: { least?: number } }) => AudioWorkletProcessor & {
    process(ins: Float32Array[][], outs: Float32Array[][]): boolean;
  },
): void;
