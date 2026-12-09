import { describe, expect, it } from 'vitest';
import * as actionsJsonRoute from '@/app/actions.json/route';
import * as rwaRoute from '@/app/api/actions/rwa/[assetId]/route';
import { ACTIONS_JSON, getActionsJson } from './actions-json';
import { expectActionHeaders } from './test-support';

describe('GET /actions.json', () => {
  it('maps /rwa/* to the Actions API and the Actions API to itself', async () => {
    const response = getActionsJson();
    expect(response.status).toBe(200);
    expectActionHeaders(response);
    expect(await response.json()).toEqual({
      rules: [
        { pathPattern: '/rwa/*', apiPath: '/api/actions/rwa/*' },
        { pathPattern: '/api/actions/**', apiPath: '/api/actions/**' },
      ],
    });
    expect(ACTIONS_JSON.rules).toHaveLength(2);
  });

  it('is wired in the route with OPTIONS support', async () => {
    const response = actionsJsonRoute.GET();
    expectActionHeaders(response);
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(await response.json()).toEqual(ACTIONS_JSON);

    const preflight = actionsJsonRoute.OPTIONS();
    expect(preflight.status).toBe(204);
    expectActionHeaders(preflight);
    expect(actionsJsonRoute.dynamic).toBe('force-dynamic');
    expect(actionsJsonRoute.runtime).toBe('nodejs');
  });
});

describe('/api/actions/rwa/[assetId] route', () => {
  it('answers OPTIONS with 204 and the Actions headers', async () => {
    const response = rwaRoute.OPTIONS();
    expect(response.status).toBe(204);
    expectActionHeaders(response);
    expect(await response.text()).toBe('');
  });

  it('is dynamic, on the Node runtime, with GET and POST handlers', () => {
    expect(rwaRoute.dynamic).toBe('force-dynamic');
    expect(rwaRoute.runtime).toBe('nodejs');
    expect(typeof rwaRoute.GET).toBe('function');
    expect(typeof rwaRoute.POST).toBe('function');
  });
});
