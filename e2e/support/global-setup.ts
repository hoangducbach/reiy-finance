import { BFF_URL, MOCK_URL } from './env';

const TIMEOUT_MS = 90_000;

async function waitFor(url: string): Promise<void> {
  const deadline = Date.now() + TIMEOUT_MS;
  let lastError = 'no response';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`${url} did not become ready within ${TIMEOUT_MS} ms (${lastError})`);
}

/** Waits for both servers (compose already waits; this covers host runs) and clears the log. */
export default async function setup(): Promise<void> {
  await Promise.all([waitFor(`${MOCK_URL}/__health`), waitFor(`${BFF_URL}/api/health`)]);
  await fetch(`${MOCK_URL}/__reset`, { method: 'POST' });
}
