'use client';

import type { Command } from '@reiy/core';
import { useCallback } from 'react';
import { SectionLabel } from '@/components/section-label';
import { AssetSheet } from '@/features/assets/components/asset-sheet';
import { useAssetSheetParams } from '@/features/assets/hooks';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { useCommandFeed, type UseCommandFeedOptions } from '../hooks';
import { CommandList } from './command-list';
import { FeedStatus } from './feed-status';

/**
 * The home screen's live part: session and freshness, the command list and the asset sheet. Uses
 * `useSearchParams` (through the sheet params), so render it inside `<Suspense>`.
 */
export function CommandFeed({ createEventSource }: UseCommandFeedOptions = {}) {
  const { address } = useWalletSession();
  const feed = useCommandFeed(address, { createEventSource });
  const sheet = useAssetSheetParams();
  const { open } = sheet;

  const onOpen = useCallback(
    (command: Command) => open(command.assetId, command.token.mint),
    [open],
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
        <h2 id="commands-heading">
          <SectionLabel>Commands</SectionLabel>
        </h2>
        <CommandList feed={feed} onOpen={onOpen} />
      </section>

      <AssetSheet
        assetId={sheet.assetId}
        mint={sheet.mint}
        command={sheetCommand}
        onClose={sheet.close}
        onSelectMint={sheet.selectMint}
      />
    </>
  );
}
