let cached: boolean | undefined;

/**
 * Whether the browser can create a WebGL context. The probe context is released right away so it
 * does not count against the browser's limit of live contexts. The answer is cached per page.
 */
export function detectWebGL(createCanvas: () => HTMLCanvasElement = defaultCanvas): boolean {
  if (cached !== undefined) return cached;
  try {
    const canvas = createCanvas();
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as
      WebGLRenderingContext | WebGL2RenderingContext | null;
    cached = gl !== null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    cached = false;
  }
  return cached;
}

/** Test hook: forget the cached answer. */
export function resetWebGLDetection(): void {
  cached = undefined;
}

function defaultCanvas(): HTMLCanvasElement {
  return document.createElement('canvas');
}
