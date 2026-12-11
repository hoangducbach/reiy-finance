'use client';

import { Check, Copy, Share2 } from 'lucide-react';
import { useState } from 'react';
import { siTelegram, siX } from 'simple-icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import {
  shareText,
  shareUrl,
  telegramShareUrl,
  xShareUrl,
  type SharedCommand,
  type ShareTarget,
} from '../links';

export interface ShareMenuProps {
  target: ShareTarget;
  /** The command, when sharing one from the feed. */
  command?: SharedCommand;
  className?: string;
}

function BrandIcon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-4 fill-current">
      <path d={path} />
    </svg>
  );
}

/**
 * Share a listed stock token: post to X or Telegram, or copy the link. The link is the website
 * URL that unfurls into a Blink (`/rwa/{assetId}?mint=`), so friends can buy from the post.
 */
export function ShareMenu({ target, command, className }: ShareMenuProps) {
  const [copied, setCopied] = useState(false);
  // Read at click time: the menu only renders on the client.
  const link = () => shareUrl(window.location.origin, target);
  const text = shareText(target, command);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link());
      setCopied(true);
      toast.success('Link copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy the link');
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Share ${target.symbol}`}
          className={cn(
            'size-11 cursor-pointer bg-background/60 backdrop-blur-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            className,
          )}
        >
          <Share2 aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem
          className="min-h-11 cursor-pointer"
          onSelect={() => window.open(xShareUrl(text, link()), '_blank', 'noopener,noreferrer')}
        >
          <BrandIcon path={siX.path} />
          Share on X
        </DropdownMenuItem>
        <DropdownMenuItem
          className="min-h-11 cursor-pointer"
          onSelect={() =>
            window.open(telegramShareUrl(text, link()), '_blank', 'noopener,noreferrer')
          }
        >
          <BrandIcon path={siTelegram.path} />
          Share on Telegram
        </DropdownMenuItem>
        <DropdownMenuItem className="min-h-11 cursor-pointer" onSelect={() => void copy()}>
          {copied ? (
            <Check aria-hidden="true" className="size-4" />
          ) : (
            <Copy aria-hidden="true" className="size-4" />
          )}
          Copy link
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
