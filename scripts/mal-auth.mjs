import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { malToken } from "../src/lib/trackers/mal.ts";

const { MAL_CLIENT_ID: clientId, MAL_CLIENT_SECRET: clientSecret } = process.env;
if (!clientId) throw new Error("Set MAL_CLIENT_ID in .env.local before running npm run mal:auth.");
const redirect = new URL(process.env.MAL_REDIRECT_URI || "http://localhost:8787/callback");
if (redirect.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(redirect.hostname) ||
    !redirect.port || redirect.search || redirect.hash || redirect.username || redirect.password) {
  throw new Error("Use a loopback MAL_REDIRECT_URI such as http://localhost:8787/callback.");
}

// MAL supports the plain PKCE method. The verifier and state never enter Git.
const verifier = randomBytes(64).toString("base64url");
const state = randomBytes(32).toString("base64url");
const login = new URL("https://myanimelist.net/v1/oauth2/authorize");
login.search = new URLSearchParams({
  response_type: "code", client_id: clientId, redirect_uri: redirect.href,
  code_challenge_method: "plain", code_challenge: verifier, state
}).toString();

const code = await new Promise((resolve, reject) => {
  const server = createServer((req, res) => {
    const url = new URL(req.url, redirect);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.method !== "GET" || req.headers.host !== redirect.host || url.pathname !== redirect.pathname ||
        url.searchParams.get("state") !== state) {
      res.writeHead(400).end("Invalid callback.");
      return;
    }
    const code = url.searchParams.get("code");
    res.end(code ? "Code received. Check your terminal for the result." : "Authorisation cancelled.");
    server.close();
    if (!code) reject(new Error("MAL authorisation cancelled."));
    else resolve(code);
  });
  const timeout = setTimeout(() => {
    server.close();
    reject(new Error("MAL authorisation timed out. Run npm run mal:auth to try again."));
  }, 5 * 60 * 1000);
  server.once("close", () => clearTimeout(timeout));
  server.once("error", error => { clearTimeout(timeout); reject(error); });
  server.listen(Number(redirect.port), redirect.hostname, () => {
    console.log("Open this private authorisation link within five minutes.\n" + login.href);
  });
});

const issued = await malToken({ clientId, clientSecret }, {
  grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect.href
});
if (!issued.refresh_token || /[\r\n]/.test(issued.refresh_token)) throw new Error("No valid refresh token returned.");

const file = new URL("../.env.local", import.meta.url);
const existing = await readFile(file, "utf8").catch(error => {
  if (error.code === "ENOENT") return "";
  throw error;
});
const retained = existing.split(/\r?\n/).filter(line => !/^\s*(?:export\s+)?MAL_REFRESH_TOKEN\s*=/.test(line));
const text = retained.join("\n").trimEnd() + "\nMAL_REFRESH_TOKEN=" + JSON.stringify(issued.refresh_token) + "\n";
await writeFile(file, text, { mode: 0o600 });
await chmod(file, 0o600);
console.log("Saved MAL_REFRESH_TOKEN in .env.local. Keep that file private.");
