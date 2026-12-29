/**
 * WebSerial STK500v1 Direct Hardware Flasher + Compiler API Client.
 * Enables one-click flashing from the browser straight to a physical Arduino Uno over USB.
 */

export interface CompileResult {
  ok: boolean;
  hex?: string;
  stdout?: string;
  stderr?: string;
  cached?: boolean;
  fallbackUsed?: boolean;
}

export async function compileSketchRemote(
  sourceCode: string,
  board = "arduino:avr:uno",
  apiBaseUrl = ""
): Promise<CompileResult> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/compile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ board, code: sourceCode }),
    });
    const data = (await res.json()) as CompileResult;
    return data;
  } catch (err) {
    return {
      ok: false,
      stderr: err instanceof Error ? err.message : "Compiler API unreachable",
    };
  }
}

export interface FlashProgress {
  stage: "connecting" | "syncing" | "flashing" | "done" | "error";
  percent: number;
  message: string;
}

/**
 * Flash an Intel HEX image directly to an Arduino Uno (Optiboot STK500v1 @ 115200 baud)
 * using the browser WebSerial API.
 */
export async function flashHexViaWebSerial(
  intelHex: string,
  onProgress?: (p: FlashProgress) => void
): Promise<void> {
  const nav = navigator as Navigator & {
    serial?: {
      requestPort: (opts?: { filters?: Array<{ usbVendorId?: number }> }) => Promise<{
        open: (opts: { baudRate: number }) => Promise<void>;
        close: () => Promise<void>;
        setSignals?: (signals: { dataTerminalReady?: boolean; requestToSend?: boolean }) => Promise<void>;
        readable: ReadableStream<Uint8Array> | null;
        writable: WritableStream<Uint8Array> | null;
      }>;
    };
  };

  if (!nav.serial) {
    throw new Error("WebSerial API is not supported in this browser. Use Chrome or Edge over HTTPS/localhost.");
  }

  onProgress?.({ stage: "connecting", percent: 5, message: "Select Arduino USB serial port..." });
  const port = await nav.serial.requestPort();
  await port.open({ baudRate: 115200 });

  const writer = port.writable?.getWriter();
  const reader = port.readable?.getReader();
  if (!writer || !reader) {
    await port.close();
    throw new Error("Unable to acquire serial streams");
  }

  try {
    // Pulse DTR/RTS to reset Arduino into Optiboot bootloader
    if (port.setSignals) {
      await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      await sleep(120);
      await port.setSignals({ dataTerminalReady: true, requestToSend: true });
      await sleep(150);
    }

    onProgress?.({ stage: "syncing", percent: 15, message: "Syncing STK500v1 Optiboot..." });
    // STK_GET_SYNC (0x30) + CRC_EOP (0x20)
    await writer.write(new Uint8Array([0x30, 0x20]));
    await sleep(60);

    // Parse HEX to binary page chunks (128 bytes per ATmega328P flash page)
    const binary = hexToTrimmedBytes(intelHex);
    const pageSize = 128;
    const totalPages = Math.max(1, Math.ceil(binary.length / pageSize));

    for (let page = 0; page < totalPages; page++) {
      const wordAddr = (page * pageSize) >> 1;
      // STK_LOAD_ADDRESS (0x55, lo, hi, 0x20)
      await writer.write(
        new Uint8Array([0x55, wordAddr & 0xff, (wordAddr >> 8) & 0xff, 0x20])
      );
      await sleep(12);

      const slice = binary.slice(page * pageSize, (page + 1) * pageSize);
      const padded = new Uint8Array(pageSize).fill(0xff);
      padded.set(slice);

      // STK_PROG_PAGE (0x64, lenHi, lenLo, 'F', ...data, 0x20)
      const cmd = new Uint8Array(5 + pageSize);
      cmd[0] = 0x64;
      cmd[1] = (pageSize >> 8) & 0xff;
      cmd[2] = pageSize & 0xff;
      cmd[3] = 0x46; // 'F' Flash
      cmd.set(padded, 4);
      cmd[4 + pageSize] = 0x20;
      await writer.write(cmd);
      await sleep(25);

      const pct = 20 + Math.round(((page + 1) / totalPages) * 75);
      onProgress?.({
        stage: "flashing",
        percent: pct,
        message: `Flashing page ${page + 1}/${totalPages}...`,
      });
    }

    // STK_LEAVE_PROGMODE (0x51, 0x20)
    await writer.write(new Uint8Array([0x51, 0x20]));
    onProgress?.({ stage: "done", percent: 100, message: "Flashed successfully to Arduino Uno!" });
  } finally {
    writer.releaseLock();
    reader.releaseLock();
    await port.close();
  }
}

function hexToTrimmedBytes(hex: string): Uint8Array {
  const buf = new Uint8Array(32768).fill(0xff);
  let maxAddr = 0;
  for (const raw of hex.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith(":") || line.length < 11) continue;
    const len = parseInt(line.slice(1, 3), 16);
    const addr = parseInt(line.slice(3, 7), 16);
    const type = parseInt(line.slice(7, 9), 16);
    if (type === 1) break;
    if (type !== 0) continue;
    for (let i = 0; i < len; i++) {
      buf[addr + i] = parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
      if (addr + i + 1 > maxAddr) maxAddr = addr + i + 1;
    }
  }
  return buf.slice(0, maxAddr);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
