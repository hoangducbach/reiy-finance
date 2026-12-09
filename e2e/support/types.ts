/** Response shapes from apps/web/API.md, narrowed to what the e2e tests read. */

export interface DataBody<T> {
  data: T;
  attribution?: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

export interface TokenSafetyReport {
  mint: string;
  isToken2022: boolean;
  decimals: number;
  isPaused: boolean;
  inMultiplierTransitionWindow: boolean;
  activeMultiplier: number;
  permanentDelegate: string | null;
  transferHookProgramId: string | null;
  canTrade: boolean;
  blockReason?: string;
}

export interface SwapQuote {
  requestId: string;
  transaction: string;
  inAmount: string;
  outAmount: string;
  gasless: boolean;
  router: string | null;
  feeBps: number | null;
  expireAt: string | null;
  safety: TokenSafetyReport;
}

export interface LinkedAction {
  type?: string;
  label: string;
  href: string;
  parameters?: { name: string; type?: string; max?: number; required?: boolean }[];
}

export interface ActionGetResponse {
  type: 'action';
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  error?: { message: string };
  links?: { actions: LinkedAction[] };
}
