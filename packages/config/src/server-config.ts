import { z } from 'zod';

export type SolanaCluster = 'mainnet-beta' | 'devnet' | 'testnet' | 'localnet';
export type CoinGeckoKeyType = 'pro' | 'demo';

export interface ServerConfig {
  readonly solana: {
    readonly rpcUrl: string;
    readonly cluster: SolanaCluster;
    /** RPC WebSocket endpoint (SOLANA_WS_URL). Unset: web3.js derives it from `rpcUrl`. */
    readonly wsUrl?: string;
  };
  readonly coingecko: {
    readonly apiKey: string;
    readonly keyType: CoinGeckoKeyType;
    readonly baseUrl: string;
    /**
     * Price stream endpoint (COINGECKO_WS_URL). `loadServerConfig` always sets it, defaulting to
     * {@link COINGECKO_DEFAULT_WS_URL}; optional in the type so hand-built configs stay valid.
     */
    readonly wsUrl?: string;
  };
  readonly jupiter: {
    /** Optional: Jupiter serves keyless requests at a lower rate limit. */
    readonly apiKey?: string;
    readonly baseUrl: string;
    readonly referralAccount?: string;
    readonly referralFeeBps?: number;
  };
  readonly privy: {
    readonly appId?: string;
    readonly appSecret?: string;
  };
  /** Undefined when either Upstash variable is unset. */
  readonly upstash?: {
    readonly url: string;
    readonly token: string;
  };
  readonly tradfi: {
    readonly useCommercialFeed: boolean;
    /** MVP feed. Wins over Finnhub when both keys are set. */
    readonly marketstackApiKey?: string;
    readonly marketstackBaseUrl: string;
    readonly finnhubApiKey?: string;
    readonly finnhubBaseUrl: string;
    readonly commercialApiKey?: string;
  };
}

export type ServerEnv = Record<string, string | undefined>;

export const COINGECKO_PRO_BASE_URL = 'https://pro-api.coingecko.com/api/v3';
export const COINGECKO_DEMO_BASE_URL = 'https://api.coingecko.com/api/v3';
export const COINGECKO_DEFAULT_WS_URL = 'wss://stream.coingecko.com/v1';
export const JUPITER_DEFAULT_BASE_URL = 'https://api.jup.ag/swap/v2';
export const FINNHUB_DEFAULT_BASE_URL = 'https://finnhub.io/api/v1';
export const MARKETSTACK_DEFAULT_BASE_URL = 'https://api.marketstack.com/v2';
export const JUPITER_REFERRAL_FEE_BPS_MIN = 50;
export const JUPITER_REFERRAL_FEE_BPS_MAX = 255;

/** Thrown by {@link loadServerConfig}. Lists variable names only, never values. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';

  constructor(readonly issues: readonly { variable: string; problem: string }[]) {
    super(
      `Invalid server configuration:\n${issues
        .map(({ variable, problem }) => `- ${variable}: ${problem}`)
        .join('\n')}`,
    );
  }
}

const httpUrl = z.url({ protocol: /^https?$/ });
const wsUrl = z.url({ protocol: /^wss?$/ });
const clusterSchema = z.enum(['mainnet-beta', 'devnet', 'testnet', 'localnet']);
const booleanSchema = z.enum(['true', 'false']);
const base58PublicKey = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const referralFeeBps = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(JUPITER_REFERRAL_FEE_BPS_MIN).max(JUPITER_REFERRAL_FEE_BPS_MAX));

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function deepFreeze<T extends object>(value: T): Readonly<T> {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') deepFreeze(child as object);
  }
  return Object.freeze(value);
}

/**
 * Read and validate server-side configuration from environment variables.
 * Empty or whitespace-only values count as unset.
 *
 * @returns A deeply frozen config object.
 * @throws ConfigError listing every missing or invalid variable by name.
 */
export function loadServerConfig(env: ServerEnv = process.env): ServerConfig {
  const issues: { variable: string; problem: string }[] = [];

  const read = (name: string): string | undefined => {
    const value = env[name];
    return value === undefined || value.trim() === '' ? undefined : value;
  };
  const readRequired = (name: string): string | undefined => {
    const value = read(name);
    if (value === undefined) issues.push({ variable: name, problem: 'is required' });
    return value;
  };
  /** Validate a set value; the problem text is fixed so values never leak. */
  const parse = <T>(name: string, schema: z.ZodType<T>, value: string, problem: string) => {
    const result = schema.safeParse(value);
    if (!result.success) {
      issues.push({ variable: name, problem });
      return undefined;
    }
    return result.data;
  };

  // Solana
  const rpcUrlRaw = readRequired('SOLANA_RPC_URL');
  const rpcUrl = rpcUrlRaw && parse('SOLANA_RPC_URL', httpUrl, rpcUrlRaw, 'must be an http(s) URL');
  const clusterRaw = read('NEXT_PUBLIC_SOLANA_CLUSTER');
  const cluster = clusterRaw
    ? parse(
        'NEXT_PUBLIC_SOLANA_CLUSTER',
        clusterSchema,
        clusterRaw,
        `must be one of ${clusterSchema.options.join(', ')}`,
      )
    : 'mainnet-beta';
  const solanaWsUrlRaw = read('SOLANA_WS_URL');
  const solanaWsUrl =
    solanaWsUrlRaw && parse('SOLANA_WS_URL', wsUrl, solanaWsUrlRaw, 'must be a ws(s) URL');

  // CoinGecko: the pro key wins over the demo key.
  const proKey = read('COINGECKO_PRO_API_KEY');
  const demoKey = read('COINGECKO_DEMO_API_KEY');
  if (!proKey && !demoKey) {
    issues.push({
      variable: 'COINGECKO_PRO_API_KEY or COINGECKO_DEMO_API_KEY',
      problem: 'one of them is required',
    });
  }
  const coingeckoApiKey = proKey ?? demoKey;
  const keyType: CoinGeckoKeyType = proKey ? 'pro' : 'demo';
  const coingeckoBaseUrlRaw = read('COINGECKO_BASE_URL');
  const coingeckoBaseUrl = coingeckoBaseUrlRaw
    ? parse('COINGECKO_BASE_URL', httpUrl, coingeckoBaseUrlRaw, 'must be an http(s) URL')
    : keyType === 'pro'
      ? COINGECKO_PRO_BASE_URL
      : COINGECKO_DEMO_BASE_URL;
  const coingeckoWsUrlRaw = read('COINGECKO_WS_URL');
  const coingeckoWsUrl = coingeckoWsUrlRaw
    ? parse('COINGECKO_WS_URL', wsUrl, coingeckoWsUrlRaw, 'must be a ws(s) URL')
    : COINGECKO_DEFAULT_WS_URL;

  // Jupiter
  const jupiterApiKey = read('JUPITER_API_KEY');
  const jupiterBaseUrlRaw = read('JUPITER_BASE_URL');
  const jupiterBaseUrl = jupiterBaseUrlRaw
    ? parse('JUPITER_BASE_URL', httpUrl, jupiterBaseUrlRaw, 'must be an http(s) URL')
    : JUPITER_DEFAULT_BASE_URL;
  const referralAccountRaw = read('JUPITER_REFERRAL_ACCOUNT');
  const referralAccount =
    referralAccountRaw &&
    parse(
      'JUPITER_REFERRAL_ACCOUNT',
      base58PublicKey,
      referralAccountRaw,
      'must be a base58 Solana public key',
    );
  let referralFee: number | undefined;
  if (referralAccountRaw) {
    const feeRaw = read('JUPITER_REFERRAL_FEE_BPS');
    if (feeRaw === undefined) {
      issues.push({
        variable: 'JUPITER_REFERRAL_FEE_BPS',
        problem: 'is required when JUPITER_REFERRAL_ACCOUNT is set',
      });
    } else {
      referralFee = parse(
        'JUPITER_REFERRAL_FEE_BPS',
        referralFeeBps,
        feeRaw,
        `must be an integer from ${JUPITER_REFERRAL_FEE_BPS_MIN} to ${JUPITER_REFERRAL_FEE_BPS_MAX}`,
      );
    }
  }

  // Privy
  const privyAppId = read('NEXT_PUBLIC_PRIVY_APP_ID');
  const privyAppSecret = read('PRIVY_APP_SECRET');

  // Upstash: enabled only when both variables are set.
  const upstashUrlRaw = read('UPSTASH_REDIS_REST_URL');
  const upstashToken = read('UPSTASH_REDIS_REST_TOKEN');
  const upstashUrl =
    upstashUrlRaw && upstashToken
      ? parse('UPSTASH_REDIS_REST_URL', httpUrl, upstashUrlRaw, 'must be an http(s) URL')
      : undefined;

  // TradFi reference price feed
  const commercialRaw = read('USE_COMMERCIAL_TRADFI_FEED');
  const useCommercialFeed =
    commercialRaw === undefined
      ? false
      : parse(
          'USE_COMMERCIAL_TRADFI_FEED',
          booleanSchema,
          commercialRaw,
          'must be "true" or "false"',
        ) === 'true';
  // MVP mode needs one end-of-day/quote feed: Marketstack (preferred) or Finnhub.
  const marketstackApiKey = read('MARKETSTACK_API_KEY');
  const finnhubApiKey = read('FINNHUB_API_KEY');
  if (!useCommercialFeed && !marketstackApiKey && !finnhubApiKey) {
    issues.push({
      variable: 'MARKETSTACK_API_KEY or FINNHUB_API_KEY',
      problem: 'one of them is required when USE_COMMERCIAL_TRADFI_FEED is false',
    });
  }
  const marketstackBaseUrlRaw = read('MARKETSTACK_BASE_URL');
  const marketstackBaseUrl = marketstackBaseUrlRaw
    ? parse('MARKETSTACK_BASE_URL', httpUrl, marketstackBaseUrlRaw, 'must be an http(s) URL')
    : MARKETSTACK_DEFAULT_BASE_URL;
  const finnhubBaseUrlRaw = read('FINNHUB_BASE_URL');
  const finnhubBaseUrl = finnhubBaseUrlRaw
    ? parse('FINNHUB_BASE_URL', httpUrl, finnhubBaseUrlRaw, 'must be an http(s) URL')
    : FINNHUB_DEFAULT_BASE_URL;
  const commercialApiKey = useCommercialFeed
    ? readRequired('COMMERCIAL_TRADFI_API_KEY')
    : read('COMMERCIAL_TRADFI_API_KEY');

  if (
    issues.length > 0 ||
    !rpcUrl ||
    !cluster ||
    !coingeckoApiKey ||
    !coingeckoBaseUrl ||
    !coingeckoWsUrl ||
    !jupiterBaseUrl ||
    !finnhubBaseUrl ||
    !marketstackBaseUrl
  ) {
    throw new ConfigError(issues);
  }

  const config: ServerConfig = {
    solana: { rpcUrl, cluster, ...(solanaWsUrl !== undefined && { wsUrl: solanaWsUrl }) },
    coingecko: {
      apiKey: coingeckoApiKey,
      keyType,
      baseUrl: stripTrailingSlash(coingeckoBaseUrl),
      wsUrl: coingeckoWsUrl,
    },
    jupiter: {
      ...(jupiterApiKey !== undefined && { apiKey: jupiterApiKey }),
      baseUrl: stripTrailingSlash(jupiterBaseUrl),
      ...(referralAccount !== undefined && {
        referralAccount,
        referralFeeBps: referralFee,
      }),
    },
    privy: {
      ...(privyAppId !== undefined && { appId: privyAppId }),
      ...(privyAppSecret !== undefined && { appSecret: privyAppSecret }),
    },
    ...(upstashUrl !== undefined &&
      upstashToken !== undefined && { upstash: { url: upstashUrl, token: upstashToken } }),
    tradfi: {
      useCommercialFeed,
      ...(marketstackApiKey !== undefined && { marketstackApiKey }),
      marketstackBaseUrl: stripTrailingSlash(marketstackBaseUrl),
      ...(finnhubApiKey !== undefined && { finnhubApiKey }),
      finnhubBaseUrl: stripTrailingSlash(finnhubBaseUrl),
      ...(commercialApiKey !== undefined && { commercialApiKey }),
    },
  };
  return deepFreeze(config);
}
