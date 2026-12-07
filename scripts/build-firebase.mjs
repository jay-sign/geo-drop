import { execFileSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const rootDir = process.cwd();
const viteBin = resolve(rootDir, "node_modules/vite/bin/vite.js");
const clientOutDir = resolve(rootDir, "dist/client");
const outerFirebaseConfig = resolve(rootDir, "../firebase.json");
const firebasePublicDir = resolve(rootDir, "../public");

const env = {
  ...process.env,
  VITE_STATIC: "1",
  VITE_API_BASE: process.env["VITE_API_BASE"] || "https://geo-drop-api.jay-fbe.workers.dev",
};

console.log(`Building static SPA with VITE_API_BASE=${env.VITE_API_BASE}`);
execFileSync(process.execPath, [viteBin, "build"], {
  cwd: rootDir,
  env,
  stdio: "inherit",
});

if (!existsSync(resolve(clientOutDir, "index.html"))) {
  throw new Error(`Expected static entry ${resolve(clientOutDir, "index.html")} was not produced.`);
}

// Keep the outer Firebase workspace folder synced locally while staying self-contained in CI.
if (existsSync(outerFirebaseConfig)) {
  rmSync(firebasePublicDir, { recursive: true, force: true });
  cpSync(clientOutDir, firebasePublicDir, { recursive: true });
  console.log(`Copied static build to ${firebasePublicDir}`);
}
