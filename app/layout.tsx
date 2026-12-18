import './globals.css';
import './tokens.css';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { SWRConfig } from 'swr';
import { getTeamForUser, getUser } from '@/lib/db/queries';
import { siteConfig } from '@/lib/config';
import { FilmGrain } from '@/components/ui/film-grain';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.BASE_URL || 'http://localhost:3000'),
  title: { default: `${siteConfig.name} — ${siteConfig.tagline}`, template: `%s · ${siteConfig.name}` },
  description: siteConfig.description,
  openGraph: { type: 'website', locale: 'fr_FR', siteName: siteConfig.name, description: siteConfig.description },
};

export const viewport: Viewport = { themeColor: '#050505', colorScheme: 'dark' };

// Inter (licence OFL, `app/fonts/Inter-OFL.txt`) est livrée avec l'application : la construction ne dépend plus
// de Google Fonts, qui peut être injoignable depuis un serveur ou une machine de test.
const clash = localFont({
  src: './fonts/clash-display-regular.woff2',
  weight: '400',
  style: 'normal',
  variable: '--font-clash',
  display: 'swap',
});

const inter = localFont({
  src: './fonts/inter-latin-variable.woff2',
  weight: '100 900',
  style: 'normal',
  variable: '--font-inter',
  display: 'swap',
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Charte sombre partout, quel que soit le réglage de l'appareil.
    <html lang="fr" className={`${inter.variable} ${clash.variable} dark`}>
      <body className="min-h-dvh bg-background bg-fixed">
        <FilmGrain />
        <SWRConfig value={{ fallback: { '/api/user': getUser(), '/api/team': getTeamForUser() } }}>{children}</SWRConfig>
      </body>
    </html>
  );
}
