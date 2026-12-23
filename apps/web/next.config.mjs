export default {
  distDir: process.env.NEXT_DIST_DIR ?? ".next",   // lets the e2e server run beside the dev server
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${process.env.API_URL ?? "http://127.0.0.1:8010"}/api/v1/:path*`,
      },
    ];
  },
};
