import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Providers } from './providers';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

const title = 'Reiy — Buy US stocks on Solana';
const description =
  'Trade tokenized US stocks (xStocks, Ondo) on Solana: live prices, Token-2022 safety checks ' +
  'before every trade and gasless swaps from USDC.';

export const metadata: Metadata = {
  title,
  description,
  applicationName: 'Reiy Finance',
  openGraph: {
    type: 'website',
    siteName: 'Reiy Finance',
    title,
    description,
  },
  twitter: { card: 'summary', title, description },
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable}`}>
      <body className="font-sans antialiased">
        <Providers>
          <TooltipProvider>{children}</TooltipProvider>
        </Providers>
        {/* The app is dark only and has no ThemeProvider, so the theme is fixed here. */}
        <Toaster theme="dark" />
      </body>
    </html>
  );
}
