import type { Metadata } from 'next';
import { Albert_Sans } from 'next/font/google';
import './globals.css';
import { siteUrl } from '@/lib/site.ts';

const sans = Albert_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--f-sans' });

const title = 'Job tracker for freshers and juniors';
const description = 'X, Reddit, LinkedIn and Naukri in one list, sorted by level, old listings thrown out. Bring your own Monid key.';

export const viewport = { themeColor: '#f6f7f9' };

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title,
  description,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', url: '/', siteName: 'Job tracker', title, description, locale: 'en_IN' },
  twitter: { card: 'summary_large_image', title, description, creator: '@_jaydeepkarale' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body>{children}</body>
    </html>
  );
}
