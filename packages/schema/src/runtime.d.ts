// Available in every runtime SuperSim targets (browsers, workers, Bun) but not part of the ES lib.
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
declare class TextDecoder {
  decode(input?: Uint8Array): string;
}
