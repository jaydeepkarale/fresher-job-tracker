/** @type {import('next').NextConfig} */
export default {
  // Don't write AGENTS.md files into the repo during dev/build.
  agentRules: false,
  experimental: { agentUpgrade: false },
};
