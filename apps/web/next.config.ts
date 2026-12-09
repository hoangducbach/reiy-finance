import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image.
  output: 'standalone',
  // Trace files from the monorepo root so workspace packages land in the bundle.
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  // Workspace packages ship TypeScript source.
  transpilePackages: [
    '@reiy/cache',
    '@reiy/coingecko',
    '@reiy/config',
    '@reiy/core',
    '@reiy/jupiter',
    '@reiy/reference-price',
    '@reiy/solana',
  ],
  webpack(config) {
    // Workspace packages import siblings as `./x.js` (NodeNext style) while the files are `.ts`.
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      '.js': ['.ts', '.tsx', '.js'],
    };
    return config;
  },
};

export default nextConfig;
