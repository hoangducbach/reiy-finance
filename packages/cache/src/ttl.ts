export function assertValidTtl(ttlSeconds: number): void {
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError('ttlSeconds must be a finite number greater than 0');
  }
}

/** Serialize a cache value, failing early on values JSON cannot represent. */
export function serializeValue(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) {
    throw new TypeError('Cache values must be JSON-serializable');
  }
  return json;
}
