/**
 * Sanity checks of the mock upstream itself, so a broken fixture shows up as a harness failure
 * rather than as a confusing BFF failure.
 */
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getExtensionTypes,
  getPausableConfig,
  getScaledUiAmountConfig,
  unpackMint,
} from '@solana/spl-token';
import { Connection, PublicKey, VersionedTransaction } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { MOCK_URL } from '../support/env';
import {
  EMPTY_WALLET,
  GASLESS_SPONSOR,
  PAUSED_MINT,
  SOL_PAYER,
  TRADER,
  TRADER_XSTOCK_RAW,
  UNKNOWN_MINT,
  USDC_MINT,
  XSTOCK_MINT,
  solana,
} from '../support/fixtures';

/** Marks direct calls, so audits of what the BFF sent skip them. */
const PROBE = { 'x-e2e-probe': '1' };

const connection = new Connection(`${MOCK_URL}/solana`, {
  commitment: 'confirmed',
  httpHeaders: PROBE,
});

/** fetch() to the mock, marked as a probe. */
function probe(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { ...PROBE, ...(init.headers as Record<string, string>) },
  });
}

async function readMint(address: string, programId: PublicKey) {
  const info = await connection.getAccountInfo(new PublicKey(address), 'confirmed');
  expect(info).not.toBeNull();
  expect(info!.owner.equals(programId)).toBe(true);
  return unpackMint(new PublicKey(address), info, programId);
}

describe('mock Solana RPC (through @solana/web3.js)', () => {
  it('serves the legacy USDC-like mint', async () => {
    const mint = await readMint(USDC_MINT, TOKEN_PROGRAM_ID);
    expect(mint.decimals).toBe(6);
    expect(mint.isInitialized).toBe(true);
    expect(mint.tlvData.length).toBe(0);
  });

  it('serves the Token-2022 xStock-like mint: ScaledUiAmount 1.0, not paused', async () => {
    const mint = await readMint(XSTOCK_MINT, TOKEN_2022_PROGRAM_ID);
    expect(mint.decimals).toBe(8);
    expect(getExtensionTypes(mint.tlvData)).toEqual([
      ExtensionType.ScaledUiAmountConfig,
      ExtensionType.PausableConfig,
    ]);
    expect(getScaledUiAmountConfig(mint)).toMatchObject({ multiplier: 1, newMultiplier: 1 });
    expect(getPausableConfig(mint)?.paused).toBe(false);
  });

  it('serves the paused Token-2022 mint', async () => {
    const mint = await readMint(PAUSED_MINT, TOKEN_2022_PROGRAM_ID);
    expect(getPausableConfig(mint)?.paused).toBe(true);
  });

  it('returns null for an unknown account', async () => {
    expect(await connection.getAccountInfo(new PublicKey(UNKNOWN_MINT))).toBeNull();
  });

  it('serves the trader ATA with jsonParsed token accounts filtered by mint', async () => {
    const result = await connection.getParsedTokenAccountsByOwner(
      new PublicKey(TRADER),
      { mint: new PublicKey(XSTOCK_MINT) },
      'confirmed',
    );
    const ata = getAssociatedTokenAddressSync(
      new PublicKey(XSTOCK_MINT),
      new PublicKey(TRADER),
      false,
      TOKEN_2022_PROGRAM_ID,
    );
    expect(result.value).toHaveLength(1);
    expect(result.value[0]!.pubkey.equals(ata)).toBe(true);
    expect(result.value[0]!.account.data.parsed).toMatchObject({
      type: 'account',
      info: { mint: XSTOCK_MINT, owner: TRADER, state: 'initialized' },
    });
    expect(result.value[0]!.account.data.parsed.info.tokenAmount.amount).toBe(TRADER_XSTOCK_RAW);

    const empty = await connection.getParsedTokenAccountsByOwner(new PublicKey(EMPTY_WALLET), {
      mint: new PublicKey(XSTOCK_MINT),
    });
    expect(empty.value).toEqual([]);
  });

  it('answers a JSON-RPC error for unknown methods', async () => {
    const response = await probe(`${MOCK_URL}/solana`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: '1', method: 'getBlockHeight', params: [] }),
    });
    expect(await response.json()).toMatchObject({ error: { code: -32601 } });
  });
});

describe('mock Jupiter', () => {
  const orderUrl = (params: Record<string, string>) =>
    `${MOCK_URL}/jupiter/swap/v2/order?${new URLSearchParams(params).toString()}`;
  const buy = { inputMint: USDC_MINT, outputMint: XSTOCK_MINT, taker: TRADER };

  it('returns a real unsigned v0 transaction with a gasless sponsor', async () => {
    const body = await (await probe(orderUrl({ ...buy, amount: '25000000' }))).json();
    expect(body).toMatchObject({
      gasless: true,
      router: 'metis',
      signatureFeePayer: GASLESS_SPONSOR,
    });
    expect(body.signatureFeePayer).not.toBe(TRADER);
    const tx = VersionedTransaction.deserialize(Buffer.from(body.transaction, 'base64'));
    expect(tx.version).toBe(0);
    expect(tx.message.compiledInstructions.length).toBeGreaterThan(0);
    expect(tx.message.staticAccountKeys.map((key) => key.toBase58())).toEqual(
      expect.arrayContaining([GASLESS_SPONSOR, TRADER]),
    );
  });

  it('returns a one-signer transaction for the SOL payer when JupiterZ is excluded', async () => {
    const params = { ...buy, taker: SOL_PAYER, amount: '25000000', excludeRouters: 'jupiterz' };
    const body = await (await probe(orderUrl(params))).json();
    expect(body).toMatchObject({ gasless: false, mode: 'manual', signatureFeePayer: SOL_PAYER });
    const tx = VersionedTransaction.deserialize(Buffer.from(body.transaction, 'base64'));
    expect(tx.message.header.numRequiredSignatures).toBe(1);
    expect(tx.message.staticAccountKeys[0]?.toBase58()).toBe(SOL_PAYER);
  });

  it('keeps the gasless two-signer transaction for a USDC-only taker', async () => {
    const params = { ...buy, amount: '25000000', excludeRouters: 'jupiterz' };
    const body = await (await probe(orderUrl(params))).json();
    expect(body).toMatchObject({ gasless: true, signatureFeePayer: GASLESS_SPONSOR });
    const tx = VersionedTransaction.deserialize(Buffer.from(body.transaction, 'base64'));
    expect(tx.message.header.numRequiredSignatures).toBe(2);
  });

  it.each(['raydium', 'jupiterz,', 'JupiterZ'])('rejects excludeRouters=%s', async (value) => {
    const response = await probe(orderUrl({ ...buy, amount: '25000000', excludeRouters: value }));
    expect(response.status).toBe(400);
  });

  it('returns no transaction and errorCode 3 below 10 USDC', async () => {
    const body = await (await probe(orderUrl({ ...buy, amount: '9999999' }))).json();
    expect(body).toMatchObject({ transaction: '', errorCode: 3 });
  });

  it.each(['referralAccount', 'referralFee', 'slippageBps'])(
    'rejects the %s param',
    async (name) => {
      const response = await probe(orderUrl({ ...buy, amount: '25000000', [name]: '50' }));
      expect(response.status).toBe(400);
    },
  );

  it('fails /execute for requestIds starting with "fail-"', async () => {
    const execute = (requestId: string) =>
      probe(`${MOCK_URL}/jupiter/swap/v2/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signedTransaction: solana.swapTransactionBase64, requestId }),
      }).then((r) => r.json());
    expect(await execute('fail-1')).toMatchObject({ status: 'Failed', code: -1005 });
    expect(await execute('ok-1')).toMatchObject({
      status: 'Success',
      signature: solana.executeSignature,
    });
  });
});

describe('mock CoinGecko and Finnhub auth', () => {
  it('rejects CoinGecko calls without x-cg-pro-api-key', async () => {
    const response = await probe(`${MOCK_URL}/coingecko/api/v3/rwas/issuers/list`);
    expect(response.status).toBe(401);
  });

  it('rejects wallet calls without networks=solana', async () => {
    const response = await probe(
      `${MOCK_URL}/coingecko/api/v3/onchain/wallets/${TRADER}/balances?networks=eth`,
      { headers: { 'x-cg-pro-api-key': 'sanity' } },
    );
    expect(response.status).toBe(400);
  });

  it('rejects Finnhub calls without X-Finnhub-Token', async () => {
    const response = await probe(`${MOCK_URL}/finnhub/api/v1/quote?symbol=NVDA`);
    expect(response.status).toBe(401);
  });
});
