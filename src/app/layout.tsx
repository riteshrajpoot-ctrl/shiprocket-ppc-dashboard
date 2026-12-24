import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import Sidebar from '@/components/sidebar-nav'
import MainWrapper from '@/components/main-wrapper'
import DailyCheckin from '@/components/daily-checkin'
import { myPanels } from '@/lib/stark/panels'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Shiprocket PPC Dashboard',
  description: 'Performance Marketing Command Center',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The Checkout team (Checkout panel only) sees only the Checkout Google page in the side menu.
  let panels: string[] = []
  try { panels = await myPanels() } catch { /* signed out or no secret: full menu, the middleware still guards pages */ }
  const checkoutOnly = panels.length > 0 && !panels.includes('lm') && !panels.includes('quick')
  return (
    <html lang="en">
      <body className={inter.className}>
        <div style={{ display: 'flex' }}>
          <Sidebar checkoutOnly={checkoutOnly} />
          <MainWrapper>{children}</MainWrapper>
        </div>
        <DailyCheckin />
      </body>
    </html>
  )
}
