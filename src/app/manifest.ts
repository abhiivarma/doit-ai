import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'DOIT AI — Study Companion & MIKO',
    short_name: 'DOIT AI',
    description: 'Stop planning. Start doing. Gamified AI study companion with MIKO and Sarvam AI.',
    start_url: '/',
    display: 'standalone',
    background_color: '#08090A',
    theme_color: '#08090A',
    icons: [
      {
        src: '/icons/doit-mark.svg',
        sizes: '64x64',
        type: 'image/svg+xml',
      },
      {
        src: '/icons/icon-192.svg',
        sizes: '192x192',
        type: 'image/svg+xml',
      },
    ],
  };
}
