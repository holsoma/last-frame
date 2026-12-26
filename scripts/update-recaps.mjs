import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promptFor, resultSchema } from "../src/lib/recap/prompts.ts";
import { trackedEntrySchema } from "../src/lib/recap/schema.ts";

// Leave repository credentials, user configuration and tracker tokens out of the worker.
function isolatedEnv(dir, env) {
  return {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    HOME: dir, USERPROFILE: dir, TEMP: dir, TMP: dir, TMPDIR: dir, CODEX_HOME: dir,
    CODEX_API_KEY: env.OPENAI_API_KEY,
    ...(env.CODEX_RUNNER && { OPENAI_API_KEY: env.OPENAI_API_KEY, CODEX_MODEL: env.CODEX_MODEL })
  };
}

function run(file, args, input, cwd, env) {
  return new Promise((resolveRun, reject) => {
    const child = execFile(file, args, {
      cwd, env, windowsHide: true, timeout: 300_000, maxBuffer: 2_000_000
    }, (error, stdout) => {
      // Do not put model transcripts, prompt bodies or subprocess environment in CI logs.
      if (error) reject(new Error("Recap runner failed (" + (error.code ?? error.signal) + "). Check its installation and credentials."));
      else resolveRun(stdout);
    });
    child.stdin.on("error", error => { if (error.code !== "EPIPE") reject(error); });
    child.stdin.end(JSON.stringify(input));
  });
}

export async function runCodex(prompt, env = process.env) {
  if (!env.CODEX_RUNNER && !env.OPENAI_API_KEY) {
    throw new Error("Set OPENAI_API_KEY for Codex or supply CODEX_RUNNER.");
  }
  const cwd = await mkdtemp(join(tmpdir(), "last-frame-"));
  try {
    const isolated = isolatedEnv(cwd, env);
    if (env.CODEX_RUNNER) {
      const runner = resolve(env.CODEX_RUNNER);
      const useNode = /\.[cm]?js$/i.test(runner);
      const text = await run(useNode ? process.execPath : runner, useNode ? [runner] : [], prompt, cwd, isolated);
      return JSON.parse(text);
    }
    const schemaFile = join(cwd, "result.schema.json");
    const resultFile = join(cwd, "result.json");
    await writeFile(schemaFile, JSON.stringify(prompt.output_schema));
    await run("codex", [
      "exec", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--sandbox", "read-only",
      "--disable", "shell_tool", "--disable", "unified_exec", "-c", 'web_search="disabled"',
      "--output-schema", schemaFile, "--output-last-message", resultFile,
      ...(env.CODEX_MODEL ? ["--model", env.CODEX_MODEL] : []), "-"
    ], prompt, cwd, isolated);
    return JSON.parse(await readFile(resultFile, "utf8"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export async function generateRecap(request, runner = runCodex) {
  const prompt = promptFor(request);
  const result = resultSchema(request.level).parse(await runner(prompt));
  if (!result.beats || (request.level === "episode" && !result.rolling)) {
    throw new Error("Insufficient information for " + request.entry.title + " at " + request.level + " " + request.episode);
  }
  return result;
}

// Standalone mode accepts a single RecapRequest JSON document on stdin.
if (import.meta.main) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const part of process.stdin) raw += part;
  const request = JSON.parse(raw);
  request.entry = trackedEntrySchema.parse(request.entry);
  console.log(JSON.stringify(await generateRecap(request)));
}
