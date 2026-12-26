import type { NextConfig } from "next";
import { execFileSync } from "node:child_process";
import { repositorySlug } from "./src/lib/repository.ts";

function origin(){
  try {
    return execFileSync("git",["remote","get-url","origin"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();
  } catch { return ""; }
}

const config: NextConfig = {
  env: {
    NEXT_PUBLIC_REPOSITORY: repositorySlug(process.env.NEXT_PUBLIC_REPOSITORY || process.env.GITHUB_REPOSITORY || origin())
  },
  output: "export",
  trailingSlash: true,
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
  images: { unoptimized: true },
  devIndicators: false,
  agentRules: false,
  experimental: { optimizePackageImports: ["@phosphor-icons/react/ssr"] }
};
export default config;
