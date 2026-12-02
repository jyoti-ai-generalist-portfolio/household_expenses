export default function manifest() {
  return {
    name: 'Household Ledger', short_name: 'Ledger', description: 'Household expense tracking in INR.',
    start_url: '/', display: 'standalone', background_color: '#F4F6F5', theme_color: '#0B6E5F',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
