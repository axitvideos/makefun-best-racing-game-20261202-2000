// Cinder Circuit — retakes the 4 screenshots in screenshots/.
// Starts serve.ts on a scratch port, renders each ?shot= scene in headless
// Chromium at 1280x720, and converts the capture to JPEG (each shot must
// stay under the 256 KiB gate cap). Run it with: node take-shots.mjs

import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.dirname(fileURLToPath(import.meta.url));
const shotsPath = path.join(repoRoot, "shots.json");
const shotsDir = path.join(repoRoot, "screenshots");
const PORT = Number(process.env.SHOTS_PORT || 8124);
const MAX_JPEG_BYTES = 256 * 1024;

function run(command, args, options) {
  return new Promise((resolve, reject) => {
    execFile(command, args, options, (error, stdout, stderr) => {
      if (error) reject(new Error(`${command} ${args.join(" ")} failed: ${stderr || error.message}`));
      else resolve(stdout);
    });
  });
}

function findChrome() {
  const candidates = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);
  const cache = path.join(os.homedir(), ".cache", "ms-playwright");
  candidates.push(
    path.join(cache, "chromium_headless_shell-1248", "chrome-headless-shell-linux64", "chrome-headless-shell"),
    path.join(cache, "chromium-1248", "chrome-linux64", "chrome"),
  );
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return "chromium";
}

async function waitForServer(url, tries) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Server did not come up at ${url}.`);
}

async function shoot(chrome, shot) {
  const png = path.join(os.tmpdir(), `cinder-${shot.shot}.png`);
  const url = `http://localhost:${PORT}/?shot=${shot.shot}&seed=7`;
  await run(chrome, [
    "--headless",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    "--window-size=1280,720",
    "--virtual-time-budget=20000",
    `--screenshot=${png}`,
    url,
  ]);
  if (!fs.existsSync(png) || fs.statSync(png).size === 0) {
    throw new Error(`No capture for ${shot.shot}.`);
  }
  const out = path.join(shotsDir, shot.file);
  let quality = 6;
  for (;;) {
    await run("ffmpeg", ["-y", "-v", "error", "-i", png, "-q:v", String(quality), out]);
    const bytes = fs.statSync(out).size;
    if (bytes <= MAX_JPEG_BYTES || quality >= 14) {
      console.log(`${shot.file}: ${bytes} bytes (jpeg q:v ${quality}) — ${shot.label}`);
      break;
    }
    quality += 4;
  }
  fs.rmSync(png, { force: true });
}

const shots = JSON.parse(fs.readFileSync(shotsPath, "utf-8")).shots;
const chrome = findChrome();
console.log(`Chrome: ${chrome}`);

const server = spawn(process.execPath, ["serve.ts"], {
  cwd: repoRoot,
  env: { ...process.env, PORT: String(PORT) },
  stdio: "ignore",
});
try {
  await waitForServer(`http://localhost:${PORT}/`, 40);
  fs.mkdirSync(shotsDir, { recursive: true });
  for (const shot of shots) {
    await shoot(chrome, shot);
  }
  console.log(`Done: ${shots.length} screenshots in ${shotsDir}`);
} finally {
  server.kill();
}
