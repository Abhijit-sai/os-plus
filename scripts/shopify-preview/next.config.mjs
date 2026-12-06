// Isolated UI preview only. No root env files, auth or database runtime imports.
const config={
  serverExternalPackages:["pdfmake"],
  devIndicators:false,
  agentRules:false,
  distDir:process.env.SHOPIFY_PREVIEW_DIST_DIR||".next",
  async rewrites() {
    return [
      { source: "/production", destination: "/operations/production" },
      { source: "/dashboard", destination: "/operations/dashboard" },
      { source: "/dashboard/workers", destination: "/operations/contributions" }
    ];
  }
};
export default config;
