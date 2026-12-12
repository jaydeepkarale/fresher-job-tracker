import type { Metadata } from 'next';
import { Caveat, IBM_Plex_Mono, IBM_Plex_Sans, IBM_Plex_Serif } from 'next/font/google';
import './globals.css';
import { siteUrl } from '@/lib/site.ts';

const sans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--f-sans' });
const serif = IBM_Plex_Serif({ subsets: ['latin'], weight: ['600', '700'], variable: '--f-serif' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['500', '600'], variable: '--f-mono' });
const pen = Caveat({ subsets: ['latin'], weight: ['700'], variable: '--f-pen' });

const title = 'Job tracker for freshers and juniors';
const description = 'X, Reddit, LinkedIn and Naukri in one list, sorted by level, old listings thrown out. Bring your own Monid key.';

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
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable} ${pen.variable}`}>
      <body>{children}</body>
    </html>
  );
}
