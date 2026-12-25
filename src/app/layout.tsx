import type { Metadata, Viewport } from 'next';
import {
  Inter,
  JetBrains_Mono,
  Noto_Sans_Telugu,
  Oxanium,
  Sora,
  Space_Grotesk,
} from 'next/font/google';
import 'katex/dist/katex.min.css';
import './globals.css';
import { AppProvider } from '@/components/providers/AppProvider';
import { SmoothScrollProvider } from '@/components/providers/SmoothScrollProvider';
import { ScrollProgressBar } from '@/components/ui/ScrollProgressBar';

const sora = Sora({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-sora',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

const oxanium = Oxanium({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-oxanium',
  display: 'swap',
});

const notoTelugu = Noto_Sans_Telugu({
  subsets: ['telugu'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-telugu',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'DOIT AI — Stop planning. Start doing.',
  description:
    'Gamified AI study companion with MIKO and Sarvam AI. Turn overwhelming syllabi into focused study blocks, stay present, and prove what you learned.',
  icons: {
    icon: '/icons/doit-mark.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#08090A',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${sora.variable} ${inter.variable} ${spaceGrotesk.variable} ${oxanium.variable} ${notoTelugu.variable} ${jetbrainsMono.variable} h-full antialiased dark`}
    >
      <body className="min-h-full bg-[#08090A] text-[#F7F8F8] flex flex-col">
        <AppProvider>
          <SmoothScrollProvider>
            <ScrollProgressBar />
            {children}
          </SmoothScrollProvider>
        </AppProvider>
      </body>
    </html>
  );
}
