import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Archivos de las reglas: hasta 4 MB (Vercel corta los cuerpos en 4.5 MB). Ver lib/archivos.ts.
    serverActions: { bodySizeLimit: "5mb" },
  },
};

export default nextConfig;
