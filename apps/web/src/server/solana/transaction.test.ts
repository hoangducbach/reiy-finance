import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { TransactionDecodeError, requiredSigners } from './transaction';

function key(seed: number): PublicKey {
  return new PublicKey(new Uint8Array(32).fill(seed));
}

const TAKER = key(1);
const SPONSOR = key(2);
const RECIPIENT = key(3);
const BLOCKHASH = key(9).toBase58();

function transfer(from: PublicKey) {
  return SystemProgram.transfer({ fromPubkey: from, toPubkey: RECIPIENT, lamports: 1 });
}

function legacyTx(feePayer: PublicKey, ...extraSigners: PublicKey[]): string {
  const tx = new Transaction({ feePayer, recentBlockhash: BLOCKHASH });
  tx.add(transfer(feePayer), ...extraSigners.map(transfer));
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');
}

function v0Tx(feePayer: PublicKey, ...extraSigners: PublicKey[]): string {
  const message = new TransactionMessage({
    payerKey: feePayer,
    recentBlockhash: BLOCKHASH,
    instructions: [transfer(feePayer), ...extraSigners.map(transfer)],
  }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(message).serialize()).toString('base64');
}

describe('requiredSigners', () => {
  it.each([
    ['legacy', legacyTx],
    ['v0', v0Tx],
  ])('returns the single fee payer of a %s transaction', (_label, build) => {
    expect(requiredSigners(build(TAKER))).toEqual([TAKER.toBase58()]);
  });

  it.each([
    ['legacy', legacyTx],
    ['v0', v0Tx],
  ])('returns the sponsor first and the taker second for a %s gasless shape', (_label, build) => {
    expect(requiredSigners(build(SPONSOR, TAKER))).toEqual([SPONSOR.toBase58(), TAKER.toBase58()]);
  });

  it('starts with the signature count the wallet has to fill (AQAA = 1, AgAA = 2)', () => {
    expect(v0Tx(TAKER).startsWith('AQAA')).toBe(true);
    expect(v0Tx(SPONSOR, TAKER).startsWith('AgAA')).toBe(true);
  });

  it('ignores signatures already present (a partially signed transaction)', () => {
    const sponsor = Keypair.generate();
    const tx = new Transaction({ feePayer: sponsor.publicKey, recentBlockhash: BLOCKHASH });
    tx.add(transfer(sponsor.publicKey), transfer(TAKER));
    tx.partialSign(sponsor);
    const base64 = tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString('base64');
    expect(requiredSigners(base64)).toEqual([sponsor.publicKey.toBase58(), TAKER.toBase58()]);
  });

  it.each([
    ['an empty string', ''],
    ['non-base64 text', 'not a transaction!'],
    ['base64 with a bad length', 'AQAB='],
    ['too few bytes', 'AQAA'],
    ['a truncated transaction', v0Tx(TAKER).slice(0, 120)],
    ['zero signature slots', Buffer.from([0, 0, 0, 0, 0]).toString('base64')],
  ])('throws TransactionDecodeError for %s', (_label, input) => {
    expect(() => requiredSigners(input)).toThrow(TransactionDecodeError);
  });

  it.each([2, 4])(
    'throws when the header asks for %i signers but the transaction has 1 slot',
    (count) => {
      // v0 layout: [sig count = 1][64-byte sig][0x80 version prefix][numRequiredSignatures]...
      const tampered = Buffer.from(v0Tx(TAKER), 'base64');
      expect(tampered[66]).toBe(1);
      tampered[66] = count;
      expect(() => requiredSigners(tampered.toString('base64'))).toThrow(TransactionDecodeError);
    },
  );
});
