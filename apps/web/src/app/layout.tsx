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

const title = 'Reiy Finance: US stocks on Solana';
const description =
  'Clear buy and sell commands for tokenized US stocks. Safety-checked before you sign, gasless from USDC.';

export const metadata: Metadata = {
  title: { default: title, template: '%s · Reiy Finance' },
  description,
  applicationName: 'Reiy Finance',
  openGraph: {
    type: 'website',
    siteName: 'Reiy Finance',
    title,
    description,
  },
  twitter: { card: 'summary_large_image', title, description },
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
