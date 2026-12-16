import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  experimental: {
    // Pinned by the framework's security upgrade flow (Next 16.4.2 -> 16.5.2).
    agentUpgrade: 'security',
  },
}

export default nextConfig
