import { describe, expect, it } from 'vitest';
import type { ServerEnv } from './server-config.js';
import {
  COINGECKO_DEFAULT_WS_URL,
  COINGECKO_DEMO_BASE_URL,
  COINGECKO_PRO_BASE_URL,
  ConfigError,
  DEMO_ASSET_DEFAULT_PRICE_USD,
  DEMO_ASSET_DEFAULT_REFERENCE_USD,
  FINNHUB_DEFAULT_BASE_URL,
  JUPITER_DEFAULT_BASE_URL,
  MARKETSTACK_DEFAULT_BASE_URL,
  SOLANA_DEVNET_DEFAULT_RPC_URL,
  SOLANA_SAFETY_POLL_DEFAULT_MS,
  SOLANA_SAFETY_POLL_MIN_MS,
  loadServerConfig,
} from './server-config.js';

// Fake test values, chosen so a leak into an error message is easy to detect.
const SECRETS = {
  SOLANA_RPC_URL: 'https://rpc.example.com/?api-key=secret-rpc-key',
  COINGECKO_PRO_API_KEY: 'secret-cg-pro',
  COINGECKO_DEMO_API_KEY: 'secret-cg-demo',
  JUPITER_API_KEY: 'secret-jup',
  PRIVY_APP_SECRET: 'secret-privy',
  UPSTASH_REDIS_REST_TOKEN: 'secret-upstash',
  FINNHUB_API_KEY: 'secret-finnhub',
  COMMERCIAL_TRADFI_API_KEY: 'secret-commercial',
};

const REFERRAL_ACCOUNT = 'So11111111111111111111111111111111111111112';

function validEnv(overrides: ServerEnv = {}): ServerEnv {
  return {
    SOLANA_RPC_URL: SECRETS.SOLANA_RPC_URL,
    NEXT_PUBLIC_SOLANA_CLUSTER: 'mainnet-beta',
    COINGECKO_PRO_API_KEY: SECRETS.COINGECKO_PRO_API_KEY,
    JUPITER_API_KEY: SECRETS.JUPITER_API_KEY,
    FINNHUB_API_KEY: SECRETS.FINNHUB_API_KEY,
    USE_COMMERCIAL_TRADFI_FEED: 'false',
    ...overrides,
  };
}

function loadError(env: ServerEnv): ConfigError {
  try {
    loadServerConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error('Expected loadServerConfig to throw');
}

describe('loadServerConfig', () => {
  it('loads a full valid config grouped by concern', () => {
    const config = loadServerConfig(
      validEnv({
        NEXT_PUBLIC_SOLANA_CLUSTER: 'devnet',
        COINGECKO_BASE_URL: 'https://cg.example.com/api/v3/',
        COINGECKO_WS_URL: 'wss://stream.example.com/v1',
        SOLANA_WS_URL: 'wss://rpc.example.com/ws',
        JUPITER_BASE_URL: 'https://jup.example.com',
        JUPITER_REFERRAL_ACCOUNT: REFERRAL_ACCOUNT,
        JUPITER_REFERRAL_FEE_BPS: '100',
        NEXT_PUBLIC_PRIVY_APP_ID: 'privy-app',
        PRIVY_APP_SECRET: SECRETS.PRIVY_APP_SECRET,
        UPSTASH_REDIS_REST_URL: 'https://redis.example.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: SECRETS.UPSTASH_REDIS_REST_TOKEN,
        COMMERCIAL_TRADFI_API_KEY: SECRETS.COMMERCIAL_TRADFI_API_KEY,
        FINNHUB_BASE_URL: 'https://finnhub.example.com/api/v1/',
      }),
    );

    expect(config).toEqual({
      solana: {
        rpcUrl: SECRETS.SOLANA_RPC_URL,
        cluster: 'devnet',
        wsUrl: 'wss://rpc.example.com/ws',
        safetyTransport: 'poll',
        safetyPollMs: SOLANA_SAFETY_POLL_DEFAULT_MS,
      },
      coingecko: {
        apiKey: SECRETS.COINGECKO_PRO_API_KEY,
        keyType: 'pro',
        baseUrl: 'https://cg.example.com/api/v3',
        wsUrl: 'wss://stream.example.com/v1',
      },
      jupiter: {
        apiKey: SECRETS.JUPITER_API_KEY,
        baseUrl: 'https://jup.example.com',
        referralAccount: REFERRAL_ACCOUNT,
        referralFeeBps: 100,
      },
      privy: { appId: 'privy-app', appSecret: SECRETS.PRIVY_APP_SECRET },
      upstash: {
        url: 'https://redis.example.upstash.io',
        token: SECRETS.UPSTASH_REDIS_REST_TOKEN,
      },
      tradfi: {
        useCommercialFeed: false,
        finnhubApiKey: SECRETS.FINNHUB_API_KEY,
        marketstackBaseUrl: MARKETSTACK_DEFAULT_BASE_URL,
        marketstackHistory: false,
        finnhubBaseUrl: 'https://finnhub.example.com/api/v1',
        commercialApiKey: SECRETS.COMMERCIAL_TRADFI_API_KEY,
      },
      commands: { buyEnterDiscountPct: 0.8 },
    });
  });

  it('applies defaults for optional variables', () => {
    const config = loadServerConfig({
      SOLANA_RPC_URL: SECRETS.SOLANA_RPC_URL,
      COINGECKO_PRO_API_KEY: SECRETS.COINGECKO_PRO_API_KEY,
      JUPITER_API_KEY: SECRETS.JUPITER_API_KEY,
      FINNHUB_API_KEY: SECRETS.FINNHUB_API_KEY,
    });

    expect(config.solana.cluster).toBe('mainnet-beta');
    expect(config.coingecko.baseUrl).toBe(COINGECKO_PRO_BASE_URL);
    expect(config.coingecko.wsUrl).toBe(COINGECKO_DEFAULT_WS_URL);
    expect(config.solana.wsUrl).toBeUndefined();
    expect('wsUrl' in config.solana).toBe(false);
    expect(config.jupiter).toEqual({
      apiKey: SECRETS.JUPITER_API_KEY,
      baseUrl: JUPITER_DEFAULT_BASE_URL,
    });
    expect(config.privy).toEqual({});
    expect(config.upstash).toBeUndefined();
    expect(config.tradfi).toEqual({
      useCommercialFeed: false,
      finnhubApiKey: SECRETS.FINNHUB_API_KEY,
      marketstackBaseUrl: MARKETSTACK_DEFAULT_BASE_URL,
      marketstackHistory: false,
      finnhubBaseUrl: FINNHUB_DEFAULT_BASE_URL,
    });
  });

  it('accepts a missing JUPITER_API_KEY for keyless Jupiter access', () => {
    const config = loadServerConfig(validEnv({ JUPITER_API_KEY: '' }));
    expect(config.jupiter).toEqual({ baseUrl: JUPITER_DEFAULT_BASE_URL });
    expect('apiKey' in config.jupiter).toBe(false);
  });

  it('rejects a FINNHUB_BASE_URL that is not http(s)', () => {
    const error = loadError(validEnv({ FINNHUB_BASE_URL: 'ftp://finnhub.example.com' }));
    expect(error.issues.map((issue) => issue.variable)).toEqual(['FINNHUB_BASE_URL']);
  });

  it('treats empty and whitespace-only strings as unset', () => {
    const config = loadServerConfig(
      validEnv({
        NEXT_PUBLIC_SOLANA_CLUSTER: '',
        COINGECKO_BASE_URL: '  ',
        COINGECKO_WS_URL: '',
        SOLANA_WS_URL: ' ',
        JUPITER_BASE_URL: '',
        JUPITER_REFERRAL_ACCOUNT: '',
        NEXT_PUBLIC_PRIVY_APP_ID: '',
        PRIVY_APP_SECRET: '',
        UPSTASH_REDIS_REST_URL: '',
        UPSTASH_REDIS_REST_TOKEN: '',
        USE_COMMERCIAL_TRADFI_FEED: '',
        COMMERCIAL_TRADFI_API_KEY: '',
      }),
    );

    expect(config.solana.cluster).toBe('mainnet-beta');
    expect(config.coingecko.baseUrl).toBe(COINGECKO_PRO_BASE_URL);
    expect(config.jupiter.baseUrl).toBe(JUPITER_DEFAULT_BASE_URL);
    expect(config.jupiter.referralAccount).toBeUndefined();
    expect(config.privy).toEqual({});
    expect(config.upstash).toBeUndefined();
    expect(config.tradfi.useCommercialFeed).toBe(false);
  });

  it('returns a deeply frozen object', () => {
    const config = loadServerConfig(validEnv());
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.solana)).toBe(true);
    expect(Object.isFrozen(config.coingecko)).toBe(true);
    expect(Object.isFrozen(config.tradfi)).toBe(true);
  });

  describe('coingecko', () => {
    it('prefers the pro key over the demo key', () => {
      const config = loadServerConfig(
        validEnv({ COINGECKO_DEMO_API_KEY: SECRETS.COINGECKO_DEMO_API_KEY }),
      );
      expect(config.coingecko).toEqual({
        apiKey: SECRETS.COINGECKO_PRO_API_KEY,
        keyType: 'pro',
        baseUrl: COINGECKO_PRO_BASE_URL,
        wsUrl: COINGECKO_DEFAULT_WS_URL,
      });
    });

    it('falls back to the demo key and demo base URL', () => {
      const config = loadServerConfig(
        validEnv({
          COINGECKO_PRO_API_KEY: '',
          COINGECKO_DEMO_API_KEY: SECRETS.COINGECKO_DEMO_API_KEY,
        }),
      );
      expect(config.coingecko).toEqual({
        apiKey: SECRETS.COINGECKO_DEMO_API_KEY,
        keyType: 'demo',
        baseUrl: COINGECKO_DEMO_BASE_URL,
        wsUrl: COINGECKO_DEFAULT_WS_URL,
      });
    });

    it('lets COINGECKO_BASE_URL override the default', () => {
      const config = loadServerConfig(
        validEnv({ COINGECKO_BASE_URL: 'https://proxy.example.com/cg' }),
      );
      expect(config.coingecko.baseUrl).toBe('https://proxy.example.com/cg');
    });

    it('requires at least one key', () => {
      const error = loadError(validEnv({ COINGECKO_PRO_API_KEY: undefined }));
      expect(error.message).toContain('COINGECKO_PRO_API_KEY or COINGECKO_DEMO_API_KEY');
    });

    it('rejects an invalid base URL', () => {
      const error = loadError(validEnv({ COINGECKO_BASE_URL: 'not a url' }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['COINGECKO_BASE_URL']);
    });

    it('lets COINGECKO_WS_URL override the stream URL', () => {
      const config = loadServerConfig(validEnv({ COINGECKO_WS_URL: 'ws://localhost:8080/v1' }));
      expect(config.coingecko.wsUrl).toBe('ws://localhost:8080/v1');
    });

    it.each(['https://stream.coingecko.com/v1', 'not a url'])(
      'rejects COINGECKO_WS_URL=%s',
      (value) => {
        const error = loadError(validEnv({ COINGECKO_WS_URL: value }));
        expect(error.issues.map((issue) => issue.variable)).toEqual(['COINGECKO_WS_URL']);
      },
    );
  });

  describe('solana websocket', () => {
    it('accepts a ws(s) SOLANA_WS_URL', () => {
      const config = loadServerConfig(validEnv({ SOLANA_WS_URL: 'ws://127.0.0.1:8900' }));
      expect(config.solana.wsUrl).toBe('ws://127.0.0.1:8900');
    });

    it.each(['https://rpc.example.com', 'nope'])('rejects SOLANA_WS_URL=%s', (value) => {
      const error = loadError(validEnv({ SOLANA_WS_URL: value }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['SOLANA_WS_URL']);
    });
  });

  describe('solana safety transport', () => {
    it('defaults to polling every 10 s, safe on rate-limited RPC plans', () => {
      const config = loadServerConfig(validEnv());
      expect(config.solana.safetyTransport).toBe('poll');
      expect(config.solana.safetyPollMs).toBe(10_000);
      expect(SOLANA_SAFETY_POLL_DEFAULT_MS).toBe(10_000);
      expect(SOLANA_SAFETY_POLL_MIN_MS).toBe(2_000);
    });

    it('accepts subscribe and a custom poll interval', () => {
      const config = loadServerConfig(
        validEnv({ SOLANA_SAFETY_TRANSPORT: 'subscribe', SOLANA_SAFETY_POLL_MS: '2000' }),
      );
      expect(config.solana.safetyTransport).toBe('subscribe');
      expect(config.solana.safetyPollMs).toBe(2_000);
    });

    it('treats blank values as unset', () => {
      const config = loadServerConfig(
        validEnv({ SOLANA_SAFETY_TRANSPORT: ' ', SOLANA_SAFETY_POLL_MS: '' }),
      );
      expect(config.solana.safetyTransport).toBe('poll');
      expect(config.solana.safetyPollMs).toBe(10_000);
    });

    it.each(['websocket', 'POLL'])('rejects SOLANA_SAFETY_TRANSPORT=%s', (value) => {
      const error = loadError(validEnv({ SOLANA_SAFETY_TRANSPORT: value }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['SOLANA_SAFETY_TRANSPORT']);
    });

    it.each(['1999', '0', '-5000', '10s', '2500.5'])(
      'rejects SOLANA_SAFETY_POLL_MS=%s',
      (value) => {
        const error = loadError(validEnv({ SOLANA_SAFETY_POLL_MS: value }));
        expect(error.issues).toEqual([
          {
            variable: 'SOLANA_SAFETY_POLL_MS',
            problem: 'must be an integer of at least 2000 (milliseconds)',
          },
        ]);
      },
    );
  });

  describe('devnet demo', () => {
    const DEMO_MINT = 'DemoMint1111111111111111111111111111111111';

    it('is off without DEMO_ASSET_MINT, even when the other demo variables are set', () => {
      const config = loadServerConfig(
        validEnv({
          SOLANA_DEVNET_RPC_URL: 'not-a-url',
          DEMO_ASSET_PRICE_USD: 'abc',
          DEMO_ASSET_MINT: ' ',
        }),
      );
      expect(config.demo).toBeUndefined();
      expect('demo' in config).toBe(false);
    });

    it('applies the defaults when only DEMO_ASSET_MINT is set', () => {
      const config = loadServerConfig(validEnv({ DEMO_ASSET_MINT: DEMO_MINT }));
      expect(config.demo).toEqual({
        assetMint: DEMO_MINT,
        devnetRpcUrl: SOLANA_DEVNET_DEFAULT_RPC_URL,
        priceUsd: DEMO_ASSET_DEFAULT_PRICE_USD,
        referenceUsd: DEMO_ASSET_DEFAULT_REFERENCE_USD,
      });
      expect(SOLANA_DEVNET_DEFAULT_RPC_URL).toBe('https://api.devnet.solana.com');
      expect(Object.isFrozen(config.demo)).toBe(true);
    });

    it('reads every demo variable', () => {
      const config = loadServerConfig(
        validEnv({
          DEMO_ASSET_MINT: DEMO_MINT,
          SOLANA_DEVNET_RPC_URL: 'https://devnet.example.com',
          SOLANA_DEVNET_WS_URL: 'wss://devnet.example.com/ws',
          DEMO_ASSET_PRICE_USD: '49.5',
          DEMO_ASSET_REFERENCE_USD: '50',
        }),
      );
      expect(config.demo).toEqual({
        assetMint: DEMO_MINT,
        devnetRpcUrl: 'https://devnet.example.com',
        devnetWsUrl: 'wss://devnet.example.com/ws',
        priceUsd: 49.5,
        referenceUsd: 50,
      });
    });

    it('lists every invalid demo variable by name', () => {
      const error = loadError(
        validEnv({
          DEMO_ASSET_MINT: 'not-base58-0OIl',
          SOLANA_DEVNET_RPC_URL: 'ftp://devnet.example.com',
          SOLANA_DEVNET_WS_URL: 'https://devnet.example.com',
          DEMO_ASSET_PRICE_USD: '-1',
          DEMO_ASSET_REFERENCE_USD: '0',
        }),
      );
      expect(error.issues.map((issue) => issue.variable)).toEqual([
        'DEMO_ASSET_MINT',
        'SOLANA_DEVNET_RPC_URL',
        'SOLANA_DEVNET_WS_URL',
        'DEMO_ASSET_PRICE_USD',
        'DEMO_ASSET_REFERENCE_USD',
      ]);
    });
  });

  describe('jupiter referral', () => {
    it('ignores the fee when no referral account is set', () => {
      const config = loadServerConfig(validEnv({ JUPITER_REFERRAL_FEE_BPS: '50' }));
      expect(config.jupiter.referralFeeBps).toBeUndefined();
    });

    it.each(['50', '255'])('accepts fee %s bps', (fee) => {
      const config = loadServerConfig(
        validEnv({ JUPITER_REFERRAL_ACCOUNT: REFERRAL_ACCOUNT, JUPITER_REFERRAL_FEE_BPS: fee }),
      );
      expect(config.jupiter.referralFeeBps).toBe(Number(fee));
    });

    it.each(['49', '256', '100.5', '-60', 'abc', '1e2'])('rejects fee %s bps', (fee) => {
      const error = loadError(
        validEnv({ JUPITER_REFERRAL_ACCOUNT: REFERRAL_ACCOUNT, JUPITER_REFERRAL_FEE_BPS: fee }),
      );
      expect(error.issues.map((issue) => issue.variable)).toEqual(['JUPITER_REFERRAL_FEE_BPS']);
    });

    it('requires the fee when a referral account is set', () => {
      const error = loadError(validEnv({ JUPITER_REFERRAL_ACCOUNT: REFERRAL_ACCOUNT }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['JUPITER_REFERRAL_FEE_BPS']);
    });

    it('rejects a referral account that is not a base58 public key', () => {
      const error = loadError(
        validEnv({ JUPITER_REFERRAL_ACCOUNT: 'not-a-key!', JUPITER_REFERRAL_FEE_BPS: '50' }),
      );
      expect(error.issues.map((issue) => issue.variable)).toEqual(['JUPITER_REFERRAL_ACCOUNT']);
    });
  });

  describe('upstash', () => {
    it.each([
      { UPSTASH_REDIS_REST_URL: 'https://redis.example.upstash.io' },
      { UPSTASH_REDIS_REST_TOKEN: SECRETS.UPSTASH_REDIS_REST_TOKEN },
    ])('is undefined when only one variable is set', (overrides) => {
      expect(loadServerConfig(validEnv(overrides)).upstash).toBeUndefined();
    });

    it('rejects an invalid URL when both variables are set', () => {
      const error = loadError(
        validEnv({
          UPSTASH_REDIS_REST_URL: 'redis.example.upstash.io',
          UPSTASH_REDIS_REST_TOKEN: SECRETS.UPSTASH_REDIS_REST_TOKEN,
        }),
      );
      expect(error.issues.map((issue) => issue.variable)).toEqual(['UPSTASH_REDIS_REST_URL']);
    });

    // The Vercel Marketplace Upstash integration names its variables KV_REST_API_URL/TOKEN.
    it('falls back to the Vercel integration variables when the Upstash pair is unset', () => {
      const config = loadServerConfig(
        validEnv({
          UPSTASH_REDIS_REST_URL: '',
          UPSTASH_REDIS_REST_TOKEN: '',
          KV_REST_API_URL: 'https://kv.example.upstash.io',
          KV_REST_API_TOKEN: SECRETS.UPSTASH_REDIS_REST_TOKEN,
        }),
      );
      expect(config.upstash).toEqual({
        url: 'https://kv.example.upstash.io',
        token: SECRETS.UPSTASH_REDIS_REST_TOKEN,
      });
    });

    it('prefers the Upstash pair and never mixes it with the KV pair', () => {
      const both = loadServerConfig(
        validEnv({
          UPSTASH_REDIS_REST_URL: 'https://redis.example.upstash.io',
          UPSTASH_REDIS_REST_TOKEN: SECRETS.UPSTASH_REDIS_REST_TOKEN,
          KV_REST_API_URL: 'https://kv.example.upstash.io',
          KV_REST_API_TOKEN: 'other-token',
        }),
      );
      expect(both.upstash?.url).toBe('https://redis.example.upstash.io');

      const mixed = loadServerConfig(
        validEnv({
          UPSTASH_REDIS_REST_URL: 'https://redis.example.upstash.io',
          UPSTASH_REDIS_REST_TOKEN: '',
          KV_REST_API_URL: '',
          KV_REST_API_TOKEN: 'other-token',
        }),
      );
      expect(mixed.upstash).toBeUndefined();
    });

    it('rejects an invalid KV URL under its own name', () => {
      const error = loadError(
        validEnv({
          UPSTASH_REDIS_REST_URL: '',
          UPSTASH_REDIS_REST_TOKEN: '',
          KV_REST_API_URL: 'kv.example.upstash.io',
          KV_REST_API_TOKEN: SECRETS.UPSTASH_REDIS_REST_TOKEN,
        }),
      );
      expect(error.issues.map((issue) => issue.variable)).toEqual(['KV_REST_API_URL']);
    });
  });

  describe('buy entry threshold', () => {
    it('defaults to the spec value', () => {
      expect(loadServerConfig(validEnv()).commands?.buyEnterDiscountPct).toBe(0.8);
    });

    it('accepts a percent between 0.05 and 5', () => {
      expect(
        loadServerConfig(validEnv({ BUY_ENTER_DISCOUNT_PCT: '0.25' })).commands
          ?.buyEnterDiscountPct,
      ).toBe(0.25);
    });

    it.each(['0', '0.01', '6', 'abc', '-1'])('rejects %j', (value) => {
      const error = loadError(validEnv({ BUY_ENTER_DISCOUNT_PCT: value }));
      expect(error.issues.map((issue) => issue.variable)).toContain('BUY_ENTER_DISCOUNT_PCT');
    });
  });

  describe('marketstack history', () => {
    it('is off by default', () => {
      expect(loadServerConfig(validEnv({})).tradfi.marketstackHistory).toBe(false);
    });

    it('turns on with MARKETSTACK_HISTORY=true', () => {
      expect(
        loadServerConfig(validEnv({ MARKETSTACK_HISTORY: 'true' })).tradfi.marketstackHistory,
      ).toBe(true);
    });

    it('rejects other values', () => {
      const error = loadError(validEnv({ MARKETSTACK_HISTORY: 'yes' }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['MARKETSTACK_HISTORY']);
    });
  });

  describe('tradfi', () => {
    it('requires the commercial key and not Finnhub in commercial mode', () => {
      const config = loadServerConfig(
        validEnv({
          USE_COMMERCIAL_TRADFI_FEED: 'true',
          FINNHUB_API_KEY: '',
          COMMERCIAL_TRADFI_API_KEY: SECRETS.COMMERCIAL_TRADFI_API_KEY,
        }),
      );
      expect(config.tradfi).toEqual({
        useCommercialFeed: true,
        marketstackBaseUrl: MARKETSTACK_DEFAULT_BASE_URL,
        marketstackHistory: false,
        finnhubBaseUrl: FINNHUB_DEFAULT_BASE_URL,
        commercialApiKey: SECRETS.COMMERCIAL_TRADFI_API_KEY,
      });
    });

    it('fails without the commercial key in commercial mode', () => {
      const error = loadError(validEnv({ USE_COMMERCIAL_TRADFI_FEED: 'true' }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['COMMERCIAL_TRADFI_API_KEY']);
    });

    it('fails without a Marketstack or Finnhub key in MVP mode', () => {
      const error = loadError(validEnv({ FINNHUB_API_KEY: '' }));
      expect(error.issues.map((issue) => issue.variable)).toEqual([
        'MARKETSTACK_API_KEY or FINNHUB_API_KEY',
      ]);
    });

    it('accepts a Marketstack key alone in MVP mode', () => {
      const config = loadServerConfig(
        validEnv({
          FINNHUB_API_KEY: '',
          MARKETSTACK_API_KEY: 'ms-secret',
          MARKETSTACK_BASE_URL: 'https://ms.example.com/v2/',
        }),
      );
      expect(config.tradfi.marketstackApiKey).toBe('ms-secret');
      expect(config.tradfi.marketstackBaseUrl).toBe('https://ms.example.com/v2');
      expect('finnhubApiKey' in config.tradfi).toBe(false);
    });

    it('rejects a MARKETSTACK_BASE_URL that is not http(s)', () => {
      const error = loadError(validEnv({ MARKETSTACK_BASE_URL: 'ftp://ms.example.com' }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['MARKETSTACK_BASE_URL']);
    });

    it.each(['TRUE', 'False', '1', 'yes', ' true'])(
      'rejects USE_COMMERCIAL_TRADFI_FEED=%s',
      (value) => {
        const error = loadError(validEnv({ USE_COMMERCIAL_TRADFI_FEED: value }));
        expect(error.issues.map((issue) => issue.variable)).toContain('USE_COMMERCIAL_TRADFI_FEED');
      },
    );
  });

  describe('failures', () => {
    it('lists every missing variable in one error', () => {
      const error = loadError({});
      expect(error).toBeInstanceOf(Error);
      expect(error.issues.map((issue) => issue.variable)).toEqual([
        'SOLANA_RPC_URL',
        'COINGECKO_PRO_API_KEY or COINGECKO_DEMO_API_KEY',
        'MARKETSTACK_API_KEY or FINNHUB_API_KEY',
      ]);
      for (const name of ['SOLANA_RPC_URL', 'MARKETSTACK_API_KEY', 'FINNHUB_API_KEY']) {
        expect(error.message).toContain(name);
      }
    });

    it('rejects an RPC URL that is not http(s)', () => {
      const error = loadError(validEnv({ SOLANA_RPC_URL: 'ftp://rpc.example.com' }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['SOLANA_RPC_URL']);
    });

    it('rejects an unknown cluster', () => {
      const error = loadError(validEnv({ NEXT_PUBLIC_SOLANA_CLUSTER: 'mainnet' }));
      expect(error.issues.map((issue) => issue.variable)).toEqual(['NEXT_PUBLIC_SOLANA_CLUSTER']);
    });

    it('never includes variable values in the error message', () => {
      const invalidSecrets = {
        SOLANA_RPC_URL: 'secret-not-a-url',
        COINGECKO_BASE_URL: 'secret-bad-cg-url',
        COINGECKO_WS_URL: 'secret-bad-cg-ws-url',
        SOLANA_WS_URL: 'secret-bad-sol-ws-url',
        SOLANA_SAFETY_TRANSPORT: 'secret-bad-transport',
        SOLANA_SAFETY_POLL_MS: 'secret-bad-poll-ms',
        JUPITER_BASE_URL: 'secret-bad-jup-url',
        JUPITER_REFERRAL_ACCOUNT: 'secret-bad-account!',
        JUPITER_REFERRAL_FEE_BPS: 'secret-bad-fee',
        UPSTASH_REDIS_REST_URL: 'secret-bad-upstash-url',
        USE_COMMERCIAL_TRADFI_FEED: 'secret-bad-bool',
        NEXT_PUBLIC_SOLANA_CLUSTER: 'secret-bad-cluster',
      };
      const env = { ...SECRETS, ...invalidSecrets };
      const error = loadError(env);

      expect(error.issues).toHaveLength(Object.keys(invalidSecrets).length);
      const output = `${error.message}\n${JSON.stringify(error.issues)}\n${String(error.stack)}`;
      for (const value of Object.values(env)) {
        if (value) expect(output).not.toContain(value);
      }
      expect(output).not.toContain('secret');
    });
  });
});
