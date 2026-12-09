import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const CLIENT_DIR = path.join(ROOT, "dist", "client");
const IOS_DIR = path.join(ROOT, "dist-ios");

const KEEP_BIBLE_ENTRIES = new Set(["vbl", "paragraphs.json", "headings-es.json"]);
const SKIP_ROOT_FILES = new Set(["sw-push.js", "manifest.json"]);

function runViteSpaBuild() {
  return new Promise((resolve, reject) => {
    const child = spawn("pnpm", ["exec", "vite", "build"], {
      cwd: ROOT,
      env: { ...process.env, CAPACITOR_BUILD: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let prerenderDone = false;
    let killTimer;

    const handleChunk = (chunk, target) => {
      const text = chunk.toString();
      target.write(text);
      if (!prerenderDone && text.includes("[prerender] Prerendered")) {
        prerenderDone = true;
        // TanStack Start's prerender worker can keep an open handle after finishing.
        killTimer = setTimeout(() => {
          if (!child.killed) child.kill("SIGTERM");
        }, 1500);
      }
    };

    child.stdout.on("data", (d) => handleChunk(d, process.stdout));
    child.stderr.on("data", (d) => handleChunk(d, process.stderr));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(killTimer);
      if (prerenderDone || code === 0) resolve();
      else reject(new Error(`vite build exited with code ${code}`));
    });
  });
}

function copyFiltered(src, dest, rel = "") {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      const childRel = rel ? `${rel}/${entry}` : entry;
      if (rel === "" && SKIP_ROOT_FILES.has(entry)) continue;
      if (rel === "bibles" && !KEEP_BIBLE_ENTRIES.has(entry)) continue;
      copyFiltered(path.join(src, entry), path.join(dest, entry), childRel);
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

console.log("[build-ios] Building SPA bundle...");
await runViteSpaBuild();

if (!fs.existsSync(path.join(CLIENT_DIR, "index.html"))) {
  throw new Error("[build-ios] dist/client/index.html was not generated.");
}

fs.rmSync(IOS_DIR, { recursive: true, force: true });
copyFiltered(CLIENT_DIR, IOS_DIR);
console.log("[build-ios] Ready in dist-ios/");
