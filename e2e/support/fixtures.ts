/** Typed access to the fixtures the mock upstream serves. */
import catalogJson from '../fixtures/catalog.json';
import solanaJson from '../fixtures/solana.json';

export const catalog = catalogJson;
export const solana = solanaJson;

export const USDC_MINT = solana.mints.usdc.address;
export const XSTOCK_MINT = solana.mints.xstock.address;
export const PAUSED_MINT = solana.mints.paused.address;
export const UNKNOWN_MINT = solana.unknownMint;

export const TRADER = solana.wallets.trader;
export const EMPTY_WALLET = solana.wallets.empty;
/** Holds SOL: with JupiterZ excluded, the mock builds an order it alone signs and pays for. */
export const SOL_PAYER = solana.wallets.solPayer;
export const GASLESS_SPONSOR = solana.wallets.gaslessSponsor;
/** Holds 50 USDC and 0.001 SOL; the mock Jupiter builds it a self-paid (not gasless) order. */
export const LOW_SOL_WALLET = solana.wallets.lowSol;

/** Raw xStock balance of the trader's associated token account. */
export const TRADER_XSTOCK_RAW = solana.tokenAccounts.find((a) => a.mint === XSTOCK_MINT)!.amount;

export const RWA = catalog.rwa;
export const ATTRIBUTION = 'Powered by CoinGecko API';

/** The Command Feed ETF and its two Solana tokens (see catalog.commandFeed). */
export const COMMAND_FEED = catalog.commandFeed;
export const FEED_XSTOCK = catalog.commandFeed.tokens.xstock;
export const FEED_ONDO = catalog.commandFeed.tokens.ondo;
