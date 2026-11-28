import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Loaded with Node's require at runtime instead of being bundled:
  // voyageai has an optional local-model import (node-llama-cpp) the bundler cannot resolve,
  // and the PDF/DOCX parsers ship their own workers and data files.
  serverExternalPackages: ["voyageai", "unpdf", "mammoth"],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
