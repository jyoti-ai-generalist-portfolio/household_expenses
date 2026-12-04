import './globals.css';
import AppShell from '@/components/AppShell';
import { redirect } from 'next/navigation';



export const metadata = {
  title: { default: 'Household Ledger', template: '%s · Household Ledger' },
  description: 'Household expense tracking in INR.',
  applicationName: 'Household Ledger',
  appleWebApp: { capable: true, title: 'Ledger', statusBarStyle: 'default' },
};
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0B6E5F' };

export default function RootLayout({ children }) {
  return (
    <html lang="en-IN">
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
