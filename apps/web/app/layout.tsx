import localFont from 'next/font/local';
import './globals.css';
import '../components/chat/chat.css';

export { rootMetadata as metadata } from '../lib/metadata';

const jakarta = localFont({ src: '../public/fonts/plus-jakarta-sans-latin.woff2', variable: '--font-jakarta', display: 'swap', weight: '200 800' });

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id" data-scroll-behavior="smooth"><body className={jakarta.variable}>{children}</body></html>;
}
