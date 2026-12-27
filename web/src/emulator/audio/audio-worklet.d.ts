declare const sampleRate: number;
declare class AudioWorkletProcessor {
  constructor(options?: { processorOptions?: unknown });
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions?: { minQueued?: number } }) => AudioWorkletProcessor & {
    process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
  },
): void;
