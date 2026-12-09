import { describe, expect, it } from 'vitest';
import { bff, mock } from '../support/client';

describe('GET /api/health', () => {
  it('answers 200 { status: "ok" } without touching any upstream', async () => {
    const since = await mock.mark();
    const response = await bff('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(await mock.requests({ since })).toEqual([]);
  });
});
