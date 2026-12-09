import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TokenInstruction,
  getMintLen,
} from '@solana/spl-token';
import { PublicKey, SystemInstruction, SystemProgram } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  encodeMintAccountData,
  fixedKey,
} from '../packages/solana/src/test-support/encode-mint.ts';
import {
  DEMO_MINT_DECIMALS,
  buildCreateDemoMintInstructions,
  buildSetPausedInstructions,
  demoMintSpace,
  explorerTxUrl,
  parseCommand,
  readDemoMintState,
  resolveAuthorityPath,
} from './demo-mint.ts';

const PAYER = fixedKey(1);
const MINT = fixedKey(2);
const AUTHORITY = fixedKey(3);

// Token-2022 instruction tags (first data byte) and extension sub-instructions (second byte).
const PAUSABLE_EXTENSION = 44;
const SCALED_UI_AMOUNT_EXTENSION = 43;
const PAUSABLE_INITIALIZE = 0;
const PAUSABLE_PAUSE = 1;
const PAUSABLE_RESUME = 2;

describe('buildCreateDemoMintInstructions', () => {
  const instructions = buildCreateDemoMintInstructions({
    payer: PAYER,
    mint: MINT,
    authority: AUTHORITY,
    lamports: 4_000_000,
  });

  it('sizes the account for the Pausable and Scaled UI Amount extensions', () => {
    expect(demoMintSpace()).toBe(
      getMintLen([ExtensionType.PausableConfig, ExtensionType.ScaledUiAmountConfig]),
    );
    const [createAccount] = instructions;
    expect(createAccount?.programId.equals(SystemProgram.programId)).toBe(true);
    const decoded = SystemInstruction.decodeCreateAccount(createAccount!);
    expect(decoded.fromPubkey.equals(PAYER)).toBe(true);
    expect(decoded.newAccountPubkey.equals(MINT)).toBe(true);
    expect(decoded.space).toBe(demoMintSpace());
    expect(decoded.lamports).toBe(4_000_000);
    expect(decoded.programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true);
  });

  it('initializes both extensions before the mint, all on Token-2022', () => {
    const [, pausable, scaled, initMint] = instructions;
    expect(instructions).toHaveLength(4);
    for (const ix of instructions.slice(1)) {
      expect(ix.programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true);
      expect(ix.keys[0]?.pubkey.equals(MINT)).toBe(true);
    }
    expect([...pausable!.data.subarray(0, 2)]).toEqual([PAUSABLE_EXTENSION, PAUSABLE_INITIALIZE]);
    expect(new PublicKey(pausable!.data.subarray(2, 34)).equals(AUTHORITY)).toBe(true);
    expect(scaled!.data[0]).toBe(SCALED_UI_AMOUNT_EXTENSION);
    expect(new PublicKey(scaled!.data.subarray(2, 34)).equals(AUTHORITY)).toBe(true);
    // The multiplier is an f64 after the authority: 1.
    expect(scaled!.data.readDoubleLE(34)).toBe(1);
    expect(initMint!.data[0]).toBe(TokenInstruction.InitializeMint2);
    expect(initMint!.data[1]).toBe(DEMO_MINT_DECIMALS);
    expect(new PublicKey(initMint!.data.subarray(2, 34)).equals(AUTHORITY)).toBe(true);
    // No freeze authority.
    expect(initMint!.data[34]).toBe(0);
  });
});

describe('buildSetPausedInstructions', () => {
  it.each([
    [true, PAUSABLE_PAUSE],
    [false, PAUSABLE_RESUME],
  ])('paused=%s sends the Pausable sub-instruction %i signed by the authority', (paused, sub) => {
    const [ix, ...rest] = buildSetPausedInstructions(MINT, AUTHORITY, paused);
    expect(rest).toEqual([]);
    expect(ix?.programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true);
    expect([...ix!.data]).toEqual([PAUSABLE_EXTENSION, sub]);
    expect(ix?.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable])).toEqual([
      [MINT.toBase58(), false, true],
      [AUTHORITY.toBase58(), true, false],
    ]);
  });
});

describe('readDemoMintState', () => {
  const account = (paused: boolean) => ({
    owner: TOKEN_2022_PROGRAM_ID,
    data: encodeMintAccountData({
      decimals: DEMO_MINT_DECIMALS,
      extensions: [
        { type: ExtensionType.PausableConfig, paused },
        {
          type: ExtensionType.ScaledUiAmountConfig,
          multiplier: 1,
          newMultiplier: 1,
          newMultiplierEffectiveTimestamp: 0n,
        },
      ],
    }),
  });

  it('reads the paused flag and the multiplier', () => {
    expect(readDemoMintState(MINT, account(true))).toMatchObject({
      isToken2022: true,
      decimals: 6,
      paused: true,
      multiplier: 1,
    });
    expect(readDemoMintState(MINT, account(false)).paused).toBe(false);
  });
});

describe('resolveAuthorityPath', () => {
  const repo = '/work/reiy-finance';

  it('defaults to ~/.config/reiy/demo-authority.json', () => {
    expect(resolveAuthorityPath({}, '/home/me', repo)).toBe(
      '/home/me/.config/reiy/demo-authority.json',
    );
  });

  it('expands ~ in DEMO_AUTHORITY_KEYPAIR', () => {
    expect(
      resolveAuthorityPath({ DEMO_AUTHORITY_KEYPAIR: '~/keys/demo.json' }, '/home/me', repo),
    ).toBe('/home/me/keys/demo.json');
  });

  it.each([join(repo, 'demo.json'), join(repo, 'scripts', 'key.json'), repo])(
    'refuses a path inside the repository: %s',
    (path) => {
      expect(() => resolveAuthorityPath({ DEMO_AUTHORITY_KEYPAIR: path }, homedir(), repo)).toThrow(
        /outside the repository/,
      );
    },
  );

  it('accepts a sibling folder whose name starts like the repository', () => {
    expect(
      resolveAuthorityPath({ DEMO_AUTHORITY_KEYPAIR: `${repo}-keys/a.json` }, '/home/me', repo),
    ).toBe(`${repo}-keys/a.json`);
  });
});

describe('CLI helpers', () => {
  it('parses the four commands only', () => {
    expect(['create', 'pause', 'resume', 'status'].map((c) => parseCommand([c]))).toEqual([
      'create',
      'pause',
      'resume',
      'status',
    ]);
    expect(parseCommand([])).toBeNull();
    expect(parseCommand(['mint'])).toBeNull();
  });

  it('links transactions to the devnet explorer', () => {
    expect(explorerTxUrl('abc')).toBe('https://explorer.solana.com/tx/abc?cluster=devnet');
  });
});
