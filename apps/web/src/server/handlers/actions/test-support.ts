/** Test-only helpers shared by the Actions handler tests. */
import { expect } from 'vitest';
import { ACTIONS_HEADERS } from './http';

/** Asserts that `response` carries every Actions CORS header. */
export function expectActionHeaders(response: Response): void {
  for (const [name, value] of Object.entries(ACTIONS_HEADERS)) {
    expect(response.headers.get(name), name).toBe(value);
  }
}
