import { ogCard, OG_SIZE } from '@/server/share/og-card';

export const alt = 'Reiy Finance: clear commands for US stocks on Solana';
export const size = OG_SIZE;
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return ogCard({
    eyebrow: 'REIY FINANCE',
    headline: 'US stocks on Solana, one clear command at a time.',
    footnote: 'Safety-checked. Gasless from USDC.',
  });
}
