import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Aquí Yace',
    short_name: 'Aquí Yace',
    description: 'A gentle digital graveyard for ideas waiting for another season.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#18261A',
    theme_color: '#2F4A2A',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
