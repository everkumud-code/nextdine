import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'NextDine — Restaurant Operating System',
  description: 'A modern point of sale and restaurant operating workspace.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
