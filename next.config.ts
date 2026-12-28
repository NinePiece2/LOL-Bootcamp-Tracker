import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'raw.githubusercontent.com',
        pathname: '/noxelisdev/LoL_DDragon/master/extras/tier/**',
      },
      {
        protocol: 'https',
        hostname: 'ddragon.leagueoflegends.com',
      },
      {
        protocol: 'https',
        hostname: 'raw.communitydragon.org',
        pathname: '/latest/plugins/rcp-be-lol-game-data/global/default/**',
      },
      {
        protocol: 'https',
        hostname: 'opgg-static.akamaized.net',
      }
    ],
  },
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  }
};

export default nextConfig;
