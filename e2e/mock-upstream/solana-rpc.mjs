/**
 * Solana JSON-RPC mock, mounted at POST /solana.
 *
 * @solana/web3.js `Connection` sends one JSON-RPC 2.0 request per call (string ids) and checks the
 * result with superstruct. The BFF uses:
 * - `getAccountInfo(mint, 'confirmed')` → method `getAccountInfo`, encoding `base64`;
 * - `getParsedTokenAccountsByOwner(owner, { mint }, 'confirmed')` → method
 *   `getTokenAccountsByOwner`, encoding `jsonParsed`.
 * - `getBalance(wallet, 'confirmed')` → method `getBalance`, from `solana.lamports` (0 for any
 *   other address).
 * The base64 variant of `getTokenAccountsByOwner`, `getMultipleAccounts` and
 * `getTokenAccountBalance` are served too, from the same fixtures. Anything else is a JSON-RPC
 * "method not found" error.
 */
import { COMMAND_FEED_TOKENS, solana } from './fixtures.mjs';
import { HttpError, tryParseJson } from './http.mjs';

const SLOT = 312_345_678;
/** Rent-exempt accounts report u64::MAX as rentEpoch; 2 ** 64 is what JSON.parse yields for it. */
const RENT_EPOCH = 2 ** 64;

/** Every account the RPC knows, keyed by address: mints and token accounts. */
const accounts = new Map();
for (const mint of Object.values(solana.mints)) {
  accounts.set(mint.address, mint);
}
for (const tokenAccount of solana.tokenAccounts) {
  accounts.set(tokenAccount.address, tokenAccount);
}
// A mint account does not contain its own address, so the Command Feed ETF tokens can serve the
// generated xStock mint bytes (Token-2022, 8 decimals, multiplier 1, not paused).
for (const token of COMMAND_FEED_TOKENS) {
  accounts.set(token.mint, { ...solana.mints.xstock, address: token.mint });
}

function base64Account(account) {
  return {
    data: [account.dataBase64, 'base64'],
    executable: false,
    lamports: account.lamports,
    owner: account.owner ?? account.programId,
    rentEpoch: RENT_EPOCH,
    space: account.space,
  };
}

function uiAmount(amount, decimals) {
  const padded = amount.padStart(decimals + 1, '0');
  const whole = padded.slice(0, padded.length - decimals);
  const fraction = padded.slice(padded.length - decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

function parsedTokenAccount(tokenAccount) {
  const isToken2022 = tokenAccount.programId === solana.programs.token2022;
  const uiAmountString = uiAmount(tokenAccount.amount, tokenAccount.decimals);
  return {
    data: {
      program: isToken2022 ? 'spl-token-2022' : 'spl-token',
      parsed: {
        info: {
          isNative: false,
          mint: tokenAccount.mint,
          owner: tokenAccount.owner,
          state: 'initialized',
          tokenAmount: {
            amount: tokenAccount.amount,
            decimals: tokenAccount.decimals,
            uiAmount: Number(uiAmountString),
            uiAmountString,
          },
        },
        type: 'account',
      },
      space: tokenAccount.space,
    },
    executable: false,
    lamports: tokenAccount.lamports,
    owner: tokenAccount.programId,
    rentEpoch: RENT_EPOCH,
    space: tokenAccount.space,
  };
}

const context = { slot: SLOT, apiVersion: '2.2.0' };

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function encodingOf(config) {
  return config && typeof config === 'object' && typeof config.encoding === 'string'
    ? config.encoding
    : 'base64';
}

function requireBase64(encoding) {
  if (encoding !== 'base64') {
    throw new RpcError(-32602, `e2e mock: encoding ${encoding} is not supported here`);
  }
}

const methods = {
  getAccountInfo([address, config]) {
    requireBase64(encodingOf(config));
    const account = accounts.get(address);
    return { context, value: account ? base64Account(account) : null };
  },

  getMultipleAccounts([addresses, config]) {
    requireBase64(encodingOf(config));
    if (!Array.isArray(addresses)) throw new RpcError(-32602, 'Invalid params');
    return {
      context,
      value: addresses.map((address) => {
        const account = accounts.get(address);
        return account ? base64Account(account) : null;
      }),
    };
  },

  getTokenAccountsByOwner([owner, filter, config]) {
    if (!filter || typeof filter !== 'object') throw new RpcError(-32602, 'Invalid params');
    const encoding = encodingOf(config);
    const matches = solana.tokenAccounts.filter(
      (account) =>
        account.owner === owner &&
        (filter.mint === undefined || account.mint === filter.mint) &&
        (filter.programId === undefined || account.programId === filter.programId),
    );
    if (encoding === 'jsonParsed') {
      return {
        context,
        value: matches.map((account) => ({
          pubkey: account.address,
          account: parsedTokenAccount(account),
        })),
      };
    }
    requireBase64(encoding);
    return {
      context,
      value: matches.map((account) => ({
        pubkey: account.address,
        account: base64Account(account),
      })),
    };
  },

  getTokenAccountBalance([address]) {
    const account = solana.tokenAccounts.find((candidate) => candidate.address === address);
    if (!account) throw new RpcError(-32602, 'Invalid param: could not find account');
    const uiAmountString = uiAmount(account.amount, account.decimals);
    return {
      context,
      value: {
        amount: account.amount,
        decimals: account.decimals,
        uiAmount: Number(uiAmountString),
        uiAmountString,
      },
    };
  },

  getBalance([address]) {
    if (typeof address !== 'string') throw new RpcError(-32602, 'Invalid params');
    return { context, value: solana.lamports[address] ?? 0 };
  },

  getHealth() {
    return 'ok';
  },

  getSlot() {
    return SLOT;
  },
};

function handleOne(request) {
  const id = request && typeof request === 'object' && 'id' in request ? request.id : null;
  if (!request || typeof request !== 'object' || request.jsonrpc !== '2.0') {
    return { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid request' } };
  }
  const method = methods[request.method];
  if (!method) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${String(request.method)}` },
    };
  }
  try {
    const params = Array.isArray(request.params) ? request.params : [];
    return { jsonrpc: '2.0', id, result: method(params) };
  } catch (error) {
    if (error instanceof RpcError) {
      return { jsonrpc: '2.0', id, error: { code: error.code, message: error.message } };
    }
    throw error;
  }
}

/** JSON-RPC method names in a request body (single or batch), for the request log. */
export function rpcMethodsOf(body) {
  const list = Array.isArray(body) ? body : [body];
  return list.map((entry) => (entry && typeof entry === 'object' ? entry.method : undefined));
}

/**
 * @param {{ method: string, path: string, rawBody: string }} request
 * @returns {{ status: number, body: unknown }}
 */
export function handleSolanaRpc({ method, path, rawBody }) {
  if (path !== '' && path !== '/') throw new HttpError(404, { error: `no route ${path}` });
  if (method !== 'POST') throw new HttpError(405, { error: 'method not allowed' });
  const body = tryParseJson(rawBody);
  if (body === undefined) {
    return {
      status: 200,
      body: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
    };
  }
  return { status: 200, body: Array.isArray(body) ? body.map(handleOne) : handleOne(body) };
}
