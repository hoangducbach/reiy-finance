/**
 * Hackathon devnet demo mint: the Token-2022 mint behind the live pause moment of the demo
 * (packages/docs/hackathon-build-plan.md, "Running the live pause demo"). Devnet only.
 *
 *   node scripts/demo-mint.ts create   # authority keypair, devnet SOL, the mint
 *   node scripts/demo-mint.ts pause    # the Command Feed shows a safety alert
 *   node scripts/demo-mint.ts resume   # the buy command comes back
 *   node scripts/demo-mint.ts status   # paused state and multiplier
 *
 * Environment: SOLANA_DEVNET_RPC_URL (default https://api.devnet.solana.com),
 * DEMO_AUTHORITY_KEYPAIR (default ~/.config/reiy/demo-authority.json, never inside the repo) and
 * DEMO_ASSET_MINT (default: the mint saved by `create` in demo-mint.json next to the keypair).
 * The secret key is never printed.
 */
import { constants as fsConstants } from 'node:fs';
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  createInitializeMint2Instruction,
  createInitializePausableConfigInstruction,
  createInitializeScaledUiAmountConfigInstruction,
  createPauseInstruction,
  createResumeInstruction,
  getMintLen,
  getPausableConfig,
  getScaledUiAmountConfig,
  unpackMint,
} from '@solana/spl-token';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from '@solana/web3.js';
import type { AccountInfo, Signer, TransactionInstruction } from '@solana/web3.js';

export const DEVNET_DEFAULT_RPC_URL = 'https://api.devnet.solana.com';
/** `getGenesisHash` of devnet: the script refuses to send anything to another cluster. */
export const DEVNET_GENESIS_HASH = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const FAUCET_URL = 'https://faucet.solana.com';
export const DEMO_MINT_DECIMALS = 6;
export const DEMO_MINT_MULTIPLIER = 1;
export const DEMO_MINT_EXTENSIONS: readonly ExtensionType[] = [
  ExtensionType.PausableConfig,
  ExtensionType.ScaledUiAmountConfig,
];
/** Airdrop when the authority holds less, so create, pause and resume never run short. */
export const MIN_BALANCE_LAMPORTS = LAMPORTS_PER_SOL / 2;
export const AIRDROP_LAMPORTS = LAMPORTS_PER_SOL;
export const MINT_FILE_NAME = 'demo-mint.json';

export const COMMANDS = ['create', 'pause', 'resume', 'status'] as const;
export type DemoCommand = (typeof COMMANDS)[number];

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export function parseCommand(argv: readonly string[]): DemoCommand | null {
  const [command] = argv;
  return COMMANDS.find((candidate) => candidate === command) ?? null;
}

/** Space of the demo mint account: the base mint plus both extensions. */
export function demoMintSpace(): number {
  return getMintLen([...DEMO_MINT_EXTENSIONS]);
}

/**
 * Creates the mint account and initializes it. Token-2022 requires every extension to be
 * initialized before the mint itself, in one transaction. No freeze authority: the demo only
 * needs pause.
 */
export function buildCreateDemoMintInstructions(keys: {
  payer: PublicKey;
  mint: PublicKey;
  authority: PublicKey;
  /** Rent-exempt minimum for {@link demoMintSpace} bytes. */
  lamports: number;
}): TransactionInstruction[] {
  const { payer, mint, authority, lamports } = keys;
  return [
    SystemProgram.createAccount({
      fromPubkey: payer,
      newAccountPubkey: mint,
      space: demoMintSpace(),
      lamports,
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    createInitializePausableConfigInstruction(mint, authority, TOKEN_2022_PROGRAM_ID),
    createInitializeScaledUiAmountConfigInstruction(
      mint,
      authority,
      DEMO_MINT_MULTIPLIER,
      TOKEN_2022_PROGRAM_ID,
    ),
    createInitializeMint2Instruction(
      mint,
      DEMO_MINT_DECIMALS,
      authority,
      null,
      TOKEN_2022_PROGRAM_ID,
    ),
  ];
}

export function buildSetPausedInstructions(
  mint: PublicKey,
  authority: PublicKey,
  paused: boolean,
): TransactionInstruction[] {
  const build = paused ? createPauseInstruction : createResumeInstruction;
  return [build(mint, authority, [], TOKEN_2022_PROGRAM_ID)];
}

export interface DemoMintState {
  isToken2022: boolean;
  decimals: number;
  paused: boolean;
  multiplier: number | null;
  mintAuthority: string | null;
}

/** The same fields the BFF's Token2022SafetyGuard reads, decoded with the spl-token getters. */
export function readDemoMintState(
  mint: PublicKey,
  account: Pick<AccountInfo<Buffer>, 'owner' | 'data'>,
): DemoMintState {
  const isToken2022 = account.owner.equals(TOKEN_2022_PROGRAM_ID);
  const decoded = unpackMint(
    mint,
    { owner: account.owner, data: account.data, executable: false, lamports: 0 },
    account.owner,
  );
  return {
    isToken2022,
    decimals: decoded.decimals,
    paused: getPausableConfig(decoded)?.paused ?? false,
    multiplier: getScaledUiAmountConfig(decoded)?.multiplier ?? null,
    mintAuthority: decoded.mintAuthority?.toBase58() ?? null,
  };
}

export function explorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

export function explorerAddressUrl(address: string): string {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}

export function isInside(path: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Where the authority keypair lives. Never inside the repository, so it cannot be committed.
 *
 * @throws Error when the path is inside `repoRoot`.
 */
export function resolveAuthorityPath(
  env: Record<string, string | undefined>,
  home: string,
  repoRoot: string,
): string {
  const configured = env.DEMO_AUTHORITY_KEYPAIR?.trim();
  const path = configured
    ? resolve(configured.replace(/^~(?=$|\/)/, home))
    : join(home, '.config', 'reiy', 'demo-authority.json');
  if (isInside(path, repoRoot)) {
    throw new Error(
      `DEMO_AUTHORITY_KEYPAIR must point outside the repository (${repoRoot}); keys are never kept in the repo`,
    );
  }
  return path;
}

// ---------------------------------------------------------------------------------------------
// Network and file I/O below; the functions above are pure and unit-tested.

async function exists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function loadOrCreateAuthority(path: string): Promise<Keypair> {
  if (await exists(path)) {
    const mode = (await stat(path)).mode & 0o777;
    if ((mode & 0o077) !== 0) {
      console.warn(
        `warning: ${path} is readable by others (mode ${mode.toString(8)}); run chmod 600`,
      );
    }
    const bytes = JSON.parse(await readFile(path, 'utf8')) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(bytes));
  }
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const keypair = Keypair.generate();
  // Solana CLI format (a JSON array of the 64 secret key bytes), so `solana` can use it too.
  await writeFile(path, JSON.stringify(Array.from(keypair.secretKey)), {
    mode: 0o600,
    flag: 'wx',
  });
  console.log(`Created the demo authority keypair at ${path} (mode 600).`);
  return keypair;
}

async function devnetConnection(rpcUrl: string): Promise<Connection> {
  const connection = new Connection(rpcUrl, 'confirmed');
  const genesis = await connection.getGenesisHash();
  if (genesis !== DEVNET_GENESIS_HASH) {
    throw new Error(`${rpcUrl} is not a devnet RPC (genesis ${genesis}); refusing to continue`);
  }
  return connection;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Polls `getSignatureStatuses` over HTTP instead of web3.js's WebSocket confirmation, so it also
 * works where only HTTPS gets out (proxies, CI).
 */
async function confirmSignature(
  connection: Connection,
  signature: string,
  lastValidBlockHeight: number,
): Promise<void> {
  for (;;) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const status = value[0];
    if (status?.err)
      throw new Error(`transaction ${signature} failed: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') {
      return;
    }
    if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) {
      throw new Error(`transaction ${signature} expired before it was confirmed`);
    }
    await sleep(500);
  }
}

async function send(
  connection: Connection,
  instructions: TransactionInstruction[],
  payer: Keypair,
  signers: Signer[] = [],
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const transaction = new Transaction({
    feePayer: payer.publicKey,
    blockhash,
    lastValidBlockHeight,
  });
  transaction.add(...instructions);
  transaction.sign(payer, ...signers);
  const signature = await connection.sendRawTransaction(transaction.serialize());
  await confirmSignature(connection, signature, lastValidBlockHeight);
  return signature;
}

async function ensureBalance(connection: Connection, authority: PublicKey): Promise<void> {
  const balance = await connection.getBalance(authority, 'confirmed');
  console.log(`Authority ${authority.toBase58()}: ${balance / LAMPORTS_PER_SOL} devnet SOL`);
  if (balance >= MIN_BALANCE_LAMPORTS) return;
  console.log(`Requesting an airdrop of ${AIRDROP_LAMPORTS / LAMPORTS_PER_SOL} devnet SOL...`);
  let signature: string;
  try {
    signature = await connection.requestAirdrop(authority, AIRDROP_LAMPORTS);
    const { lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
    await confirmSignature(connection, signature, lastValidBlockHeight);
  } catch (error) {
    const reason = (error instanceof Error ? error.message : String(error)).trim();
    // The public devnet RPC faucet is rate-limited and at times closed (410 Gone).
    throw new Error(
      `The devnet airdrop failed: ${reason}\n` +
        `Get devnet SOL for ${authority.toBase58()} at ${FAUCET_URL} (or send some from ` +
        `another devnet wallet), then run \`create\` again.`,
      { cause: error },
    );
  }
  console.log(`Airdrop confirmed: ${explorerTxUrl(signature)}`);
}

interface SavedMint {
  mint: string;
  cluster: 'devnet';
  authority: string;
  createdAt: string;
}

async function readSavedMint(path: string): Promise<SavedMint | null> {
  if (!(await exists(path))) return null;
  return JSON.parse(await readFile(path, 'utf8')) as SavedMint;
}

async function create(connection: Connection, authority: Keypair, mintFile: string): Promise<void> {
  const saved = await readSavedMint(mintFile);
  if (saved !== null && (await connection.getAccountInfo(new PublicKey(saved.mint))) !== null) {
    console.log(`The demo mint already exists (${mintFile}); delete that file to create another.`);
    printMint(saved.mint);
    return;
  }
  await ensureBalance(connection, authority.publicKey);
  const mint = Keypair.generate();
  const lamports = await connection.getMinimumBalanceForRentExemption(demoMintSpace());
  const signature = await send(
    connection,
    buildCreateDemoMintInstructions({
      payer: authority.publicKey,
      mint: mint.publicKey,
      authority: authority.publicKey,
      lamports,
    }),
    authority,
    [mint],
  );
  const record: SavedMint = {
    mint: mint.publicKey.toBase58(),
    cluster: 'devnet',
    authority: authority.publicKey.toBase58(),
    createdAt: new Date().toISOString(),
  };
  await writeFile(mintFile, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  console.log(`Created the Token-2022 demo mint: ${explorerTxUrl(signature)}`);
  console.log(`Saved to ${mintFile}`);
  printMint(record.mint);
}

function printMint(mint: string): void {
  console.log(`Mint: ${mint} (${explorerAddressUrl(mint)})`);
  console.log('Add this line to apps/web/.env.local (devnet demo only):');
  console.log(`DEMO_ASSET_MINT=${mint}`);
}

async function demoMint(
  env: Record<string, string | undefined>,
  mintFile: string,
): Promise<PublicKey> {
  const configured = env.DEMO_ASSET_MINT?.trim();
  const mint = configured || (await readSavedMint(mintFile))?.mint;
  if (!mint) throw new Error(`No demo mint: set DEMO_ASSET_MINT or run \`create\` first`);
  return new PublicKey(mint);
}

async function status(connection: Connection, mint: PublicKey): Promise<void> {
  const account = await connection.getAccountInfo(mint, 'confirmed');
  if (account === null) throw new Error(`The mint ${mint.toBase58()} does not exist on devnet`);
  const state = readDemoMintState(mint, account);
  console.log(`Mint:        ${mint.toBase58()}`);
  console.log(`Token-2022:  ${state.isToken2022}`);
  console.log(`Decimals:    ${state.decimals}`);
  console.log(`Paused:      ${state.paused}`);
  console.log(`Multiplier:  ${state.multiplier ?? 'none'}`);
  console.log(`Authority:   ${state.mintAuthority ?? 'none'}`);
  console.log(
    `Command Feed: ${state.paused ? 'safety alert (DEMOx is paused by its issuer)' : 'buy command'}`,
  );
}

async function setPaused(
  connection: Connection,
  authority: Keypair,
  mint: PublicKey,
  paused: boolean,
): Promise<void> {
  const started = Date.now();
  const signature = await send(
    connection,
    buildSetPausedInstructions(mint, authority.publicKey, paused),
    authority,
  );
  console.log(`${paused ? 'Paused' : 'Resumed'} ${mint.toBase58()} in ${Date.now() - started} ms`);
  console.log(`Signature: ${signature}`);
  console.log(explorerTxUrl(signature));
}

export async function main(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): Promise<void> {
  const command = parseCommand(argv);
  if (command === null) {
    throw new Error(`Usage: node scripts/demo-mint.ts <${COMMANDS.join('|')}>`);
  }
  const authorityPath = resolveAuthorityPath(env, homedir(), REPO_ROOT);
  const mintFile = join(dirname(authorityPath), MINT_FILE_NAME);
  const rpcUrl = env.SOLANA_DEVNET_RPC_URL?.trim() || DEVNET_DEFAULT_RPC_URL;
  const connection = await devnetConnection(rpcUrl);

  if (command === 'status') {
    await status(connection, await demoMint(env, mintFile));
    return;
  }
  const authority = await loadOrCreateAuthority(authorityPath);
  if (command === 'create') {
    await create(connection, authority, mintFile);
    return;
  }
  await setPaused(connection, authority, await demoMint(env, mintFile), command === 'pause');
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main(process.argv.slice(2), process.env).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
