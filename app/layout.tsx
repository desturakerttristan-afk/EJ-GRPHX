// @ts-ignore: CSS side-effect imports are handled by Next.js
import './globals.css';

export const metadata = {
  title: 'EJ GRPHX Orders & Sales',
  description: 'Orders and sales management for EJ GRPHX Digital Printing Services',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
