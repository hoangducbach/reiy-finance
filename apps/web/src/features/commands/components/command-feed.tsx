'use client';

import type { Command } from '@reiy/core';
import { useCallback, useRef } from 'react';
import { SectionLabel } from '@/components/section-label';
import { AssetSheet } from '@/features/assets/components/asset-sheet';
import { useAssetSheetParams } from '@/features/assets/hooks';
import { isTradableAsset, type TradeRequest } from '@/features/trade/api';
import { TradeDialog } from '@/features/trade/components/trade-dialog';
import { useTradeFlow } from '@/features/trade/use-trade-flow';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { useCommandFeed, type UseCommandFeedOptions } from '../hooks';
import { CommandList } from './command-list';
import { FeedStatus } from './feed-status';

/**
 * The home screen's live part: session and freshness, the command list, the asset sheet and the
 * trade dialog. Uses `useSearchParams` (through the sheet params), so render it inside
 * `<Suspense>`.
 */
export function CommandFeed({ createEventSource }: UseCommandFeedOptions = {}) {
  const { address } = useWalletSession();
  const feed = useCommandFeed(address, { createEventSource });
  const sheet = useAssetSheetParams();
  const { open } = sheet;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sheetOpen = sheet.assetId !== null;
  const closeSheet = sheet.close;

  const trade = useTradeFlow({
    // After a stale command: back to the live list, which already shows what changed.
    onSeeCommands: () => {
      if (sheetOpen) closeSheet();
      headingRef.current?.scrollIntoView?.({ block: 'start' });
    },
  });
  const { start } = trade;

  const onOpen = useCallback(
    (command: Command) => open(command.assetId, command.token.mint),
    [open],
  );

  // Buy and sell start the trade; without wallets (or for the devnet demo and "Why?" commands)
  // the asset sheet explains instead, with a read-only trade preview.
  const onAction = useCallback(
    (command: Command) => {
      const tradable = command.action.kind !== 'view' && isTradableAsset(command.assetId);
      if (tradable && start({ kind: 'command', command })) return;
      open(command.assetId, command.token.mint);
    },
    [open, start],
  );

  const onTrade = useCallback(
    (request: TradeRequest, amount: string) => {
      start(request, { amount, review: true });
    },
    [start],
  );

  const sheetCommand =
    feed.commands.find(
      (command) => command.assetId === sheet.assetId && command.token.mint === sheet.mint,
    ) ??
    feed.commands.find((command) => command.assetId === sheet.assetId) ??
    null;

  return (
    <>
      <div className="mt-8">
        <FeedStatus
          session={feed.commands[0]?.metrics.session ?? null}
          connection={feed.connection}
          lastEventAt={feed.lastEventAt}
        />
      </div>

      <section aria-labelledby="commands-heading" className="mt-16 flex flex-col gap-5 md:mt-20">
        <h2 id="commands-heading" ref={headingRef} className="scroll-mt-6">
          <SectionLabel>Commands</SectionLabel>
        </h2>
        <CommandList feed={feed} onOpen={onOpen} onAction={onAction} />
      </section>

      <AssetSheet
        assetId={sheet.assetId}
        mint={sheet.mint}
        command={sheetCommand}
        onClose={sheet.close}
        onSelectMint={sheet.selectMint}
        onTrade={onTrade}
        suspended={trade.state.status === 'login'}
      />

      <TradeDialog flow={trade} />
    </>
  );
}
