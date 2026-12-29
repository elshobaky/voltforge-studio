import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT ?? 4100);

interface CacheEntry {
  hex: string;
  stdout: string;
  createdAt: number;
}

const buildCache = new Map<string, CacheEntry>();

async function hasArduinoCli(): Promise<boolean> {
  try {
    await execFileAsync("arduino-cli", ["version"]);
    return true;
  } catch {
    return false;
  }
}

async function compileWithArduinoCli(
  board: string,
  code: string
): Promise<{ ok: boolean; hex?: string; stdout?: string; stderr?: string; cached?: boolean }> {
  const hash = createHash("sha256").update(`${board}::${code}`).digest("hex");
  const hit = buildCache.get(hash);
  if (hit) {
    return { ok: true, hex: hit.hex, stdout: hit.stdout, cached: true };
  }

  const workDir = await mkdtemp(join(tmpdir(), "voltforge-ino-"));
  const sketchDir = join(workDir, "sketch");
  const buildDir = join(workDir, "build");
  try {
    await import("node:fs/promises").then((fs) => fs.mkdir(sketchDir, { recursive: true }));
    await writeFile(join(sketchDir, "sketch.ino"), code, "utf8");

    const { stdout, stderr } = await execFileAsync(
      "arduino-cli",
      [
        "compile",
        "--fqbn",
        board,
        "--output-dir",
        buildDir,
        sketchDir,
      ],
      { timeout: 30_000 }
    );

    const hex = await readFile(join(buildDir, "sketch.ino.hex"), "utf8");
    buildCache.set(hash, { hex, stdout, createdAt: Date.now() });
    return { ok: true, hex, stdout, stderr, cached: false };
  } catch (err: unknown) {
    const e = err as { stderr?: string; message?: string };
    return { ok: false, stderr: e.stderr || e.message || "Compilation failed" };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && req.url === "/health") {
    const cli = await hasArduinoCli();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", arduinoCliInstalled: cli, cacheSize: buildCache.size }));
    return;
  }

  if (req.method === "POST" && req.url === "/api/compile") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    try {
      const { board = "arduino:avr:uno", code = "" } = JSON.parse(raw) as {
        board?: string;
        code?: string;
      };
      if (!code.trim()) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, stderr: "Empty sketch source code" }));
        return;
      }

      if (await hasArduinoCli()) {
        const result = await compileWithArduinoCli(board, code);
        res.writeHead(result.ok ? 200 : 422, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
        return;
      }

      // Clean informative fallback if container is run without arduino-cli installed locally
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: false,
          fallbackUsed: true,
          stderr:
            "arduino-cli is not installed on this host (use services/compiler-api/Dockerfile for full C++ builds). Client will use built-in ATmega328P AVR assembler.",
        })
      );
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, stderr: String(err) }));
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

server.listen(PORT, () => {
  console.log(`[VoltForge Compiler API] listening on http://localhost:${PORT}`);
});
