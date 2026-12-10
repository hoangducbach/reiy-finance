import { vi } from 'vitest';

/**
 * jsdom never loads images, so Radix Avatar would only ever show its fallback. This makes every
 * `new Image()` report itself loaded at once (`complete` with a width), or failed with `fail`.
 */
export function stubImageLoading({ fail = false }: { fail?: boolean } = {}) {
  vi.stubGlobal(
    'Image',
    class {
      complete = true;
      naturalWidth = fail ? 0 : 64;
      crossOrigin: string | null = null;
      referrerPolicy = '';
      src = '';
      addEventListener() {}
      removeEventListener() {}
    },
  );
}
