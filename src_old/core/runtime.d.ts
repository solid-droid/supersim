// Available in every runtime SuperSim targets (browsers, workers, Bun, Node 20+) but not part of the ES lib.
declare const crypto: {
  readonly subtle: { digest(algorithm: "SHA-256", data: Uint8Array): Promise<ArrayBuffer> };
};
