/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  // Keep Next.js output tracing scoped to this app when another lockfile is in the parent folder.
  outputFileTracingRoot: process.cwd(),
  experimental: {
    serverActions: {
      bodySizeLimit: '11mb',
    },
  },
};
export default nextConfig;
