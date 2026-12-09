/**
 * Starts `next dev` from a clean state.
 *
 * Why this exists: `next dev` (Turbopack) keeps child processes alive after the
 * main process is killed. If you stop the server with `taskkill /PID <pid> /F`
 * and start a new one, the leftover child and the new server both write
 * `.next/dev/prerender-manifest.json`. The two writes interleave, the file ends
 * with a repeated tail, and every page that needs static params fails with:
 *
 *   SyntaxError: Unexpected non-whitespace character after JSON at position 385
 *
 * This script kills every Next dev process first, waits for the file locks to
 * go, deletes `.next`, and only then starts one server.
 *
 * Usage: `npm run dev:clean`
 */

import { spawn, execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const projectDir = process.cwd();
const isWindows = process.platform === "win32";

/** Kills every process running the Next dev server, with its whole tree. */
function killStaleDevServers() {
  try {
    if (isWindows) {
      /* One line, so PowerShell cannot split an operator from its operand.
         -not keeps the dev-clean process itself out of the match. */
      const script = [
        `$me = ${process.pid};`,
        "Get-CimInstance Win32_Process |",
        "Where-Object { $_.ProcessId -ne $me -and $_.CommandLine -ne $null -and",
        "($_.Name -eq 'node.exe' -or $_.Name -eq 'cmd.exe') -and",
        "$_.CommandLine -like '*next*' -and $_.CommandLine -like '*dev*' -and",
        "-not ($_.CommandLine -like '*dev-clean*') } |",
        "ForEach-Object { (& taskkill /PID $_.ProcessId /T /F 2>&1) -join ' ' }",
      ].join(" ");

      const out = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        { encoding: "utf8" },
      );
      out
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .forEach((line) => console.log(`[dev:clean] ${line}`));
    } else {
      execFileSync("pkill", ["-f", "next dev"]);
    }
  } catch {
    /* Nothing matched — there was no stale server. */
  }
}

/** Removes `.next`, retrying because Windows holds handles for a moment. */
function removeBuildCache() {
  const target = path.join(projectDir, ".next");

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    try {
      rmSync(target, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
      console.log("[dev:clean] removed .next");
      return;
    } catch (err) {
      if (attempt === 10) {
        console.error("[dev:clean] could not remove .next:", err.message);
        process.exit(1);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    }
  }
}

killStaleDevServers();

/* Give Windows a moment to release the .next handles the killed servers held. */
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800);

removeBuildCache();

/* Run the Next CLI through this Node binary: spawning `npx.cmd` directly fails
   with EINVAL on Windows. */
const nextBin = path.join(projectDir, "node_modules", "next", "dist", "bin", "next");
if (!existsSync(nextBin)) {
  console.error("[dev:clean] next is not installed. Run `npm install` first.");
  process.exit(1);
}

const child = spawn(process.execPath, [nextBin, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: projectDir,
});

child.on("exit", (code) => process.exit(code ?? 0));
