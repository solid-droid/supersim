export function calculateFrameRate(frames: number, elapsedMilliseconds: number): number {
  if (!Number.isSafeInteger(frames) || frames < 0) {
    throw new RangeError("Frame count must be a non-negative integer");
  }
  if (!Number.isFinite(elapsedMilliseconds) || elapsedMilliseconds <= 0) {
    throw new RangeError("Elapsed time must be a positive finite number");
  }
  return Math.round((frames * 1000) / elapsedMilliseconds);
}
