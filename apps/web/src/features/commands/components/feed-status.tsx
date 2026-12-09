'use client';

import type { MarketSessionState } from '@reiy/core';
import { sessionLabel } from '@/features/market/format';
import { useNow } from '@/hooks/use-now';
import { relativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CommandFeedConnection } from '../hooks';

/** NYSE session chip and the "updated n s ago" hint under the hero line. */
export function FeedStatus({
  session,
  connection,
  lastEventAt,
}: {
  session: MarketSessionState | null;
  connection: CommandFeedConnection;
  lastEventAt: number | null;
}) {
  return (
    <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-2">
      {session ? <SessionChip session={session} /> : null}
      <Freshness connection={connection} lastEventAt={lastEventAt} />
    </div>
  );
}

function SessionChip({ session }: { session: MarketSessionState }) {
  const open = session === 'REGULAR';
  return (
    <span className="inline-flex h-7 items-center gap-2 rounded-full border border-border px-3 font-mono text-xs tracking-[0.12em] text-foreground uppercase">
      <span
        aria-hidden="true"
        className={cn('size-1.5 rounded-full', open ? 'bg-positive' : 'bg-muted-foreground')}
      />
      {sessionLabel(session)}
    </span>
  );
}

/** Its own component: the one-second tick re-renders only this text, not the feed. */
function Freshness({
  connection,
  lastEventAt,
}: {
  connection: CommandFeedConnection;
  lastEventAt: number | null;
}) {
  const now = useNow(1000);
  const age = lastEventAt !== null ? relativeTime(lastEventAt, now) : null;

  if (connection === 'failed') return null;
  if (connection === 'reconnecting') {
    return (
      <span className="font-mono text-xs text-warning">
        Reconnecting…{age ? ` last update ${age}` : ''}
      </span>
    );
  }
  if (age === null) {
    return <span className="font-mono text-xs text-muted-foreground">Connecting…</span>;
  }
  return (
    <span className="font-mono text-xs text-muted-foreground tabular-nums">
      {age === 'just now' ? 'updated just now' : `updated ${age}`}
    </span>
  );
}
