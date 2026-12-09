'use client';

import { LogOut, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { shortAddress } from '@/lib/format';
import { useWalletSession } from '../wallet-session';

const BUTTON_CLASS = 'h-11 min-w-11 cursor-pointer px-4';

/** Header sign-in: Privy login, or the short address with a sign-out menu once signed in. */
export function WalletButton() {
  const { status, address, login, logout, preload } = useWalletSession();
  // A closed login is not an error worth showing: the button simply stays "Sign in".
  const signIn = () => void login().catch(() => {});

  if (status === 'unavailable') {
    return (
      <Tooltip>
        {/* A disabled button gets no pointer or focus events, so the wrapper carries the tooltip. */}
        <TooltipTrigger asChild>
          <span tabIndex={0} className="inline-flex rounded-lg">
            <Button variant="ghost" disabled className={BUTTON_CLASS}>
              Wallet not configured
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent className="font-sans">
          Sign-in is not set up on this server yet.
        </TooltipContent>
      </Tooltip>
    );
  }

  if (status === 'loading') {
    return (
      <Button variant="outline" disabled className={BUTTON_CLASS} aria-busy="true">
        Sign in
      </Button>
    );
  }

  if (status === 'signed-out') {
    return (
      <Button
        variant="outline"
        className={BUTTON_CLASS}
        onClick={signIn}
        // Privy loads on demand; start the download as soon as a click looks likely.
        onPointerEnter={preload}
        onFocus={preload}
      >
        Sign in
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className={`${BUTTON_CLASS} font-mono tabular-nums`}>
          <Wallet aria-hidden="true" />
          {address ? shortAddress(address) : 'Signed in'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48 font-sans">
        {address && (
          <>
            <DropdownMenuLabel className="font-mono text-xs tabular-nums text-muted-foreground">
              {shortAddress(address, { head: 6, tail: 6 })}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem className="min-h-11 cursor-pointer" onSelect={() => void logout()}>
          <LogOut aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
