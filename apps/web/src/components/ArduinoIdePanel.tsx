import React, { useState } from "react";
import type { Locale } from "@circuit-sim/core-schema";
import {
  buildInstantAvrProgram,
  compileSketchRemote,
  flashHexViaWebSerial,
} from "@circuit-sim/mcu-runtime";

interface ArduinoIdePanelProps {
  componentId: string;
  sourceCode: string;
  onChangeCode: (code: string) => void;
  onUploadFirmware: (compId: string, opts: { sourceCode?: string; compiledHex?: string }) => void;
  serialLines: string[];
  onClearSerial: () => void;
  mcuPins?: Record<string, number>;
  locale: Locale;
}

export const ArduinoIdePanel: React.FC<ArduinoIdePanelProps> = ({
  componentId,
  sourceCode,
  onChangeCode,
  onUploadFirmware,
  serialLines,
  onClearSerial,
  mcuPins,
  locale,
}) => {
  const [status, setStatus] = useState<string>("");
  const [compiling, setCompiling] = useState(false);
  const [flashing, setFlashing] = useState(false);

  const handleCompileAndRun = async () => {
    setCompiling(true);
    setStatus(locale === "ar" ? "جاري التجميع عبر Compiler API..." : "Compiling via arduino-cli API...");
    const remote = await compileSketchRemote(sourceCode);
    if (remote.ok && remote.hex) {
      setStatus(
        remote.cached
          ? locale === "ar"
            ? "تم التجميع (Cache) وتشغيل .hex على avr8js"
            : "Compiled (cached) & loaded .hex into avr8js"
          : locale === "ar"
            ? "تم التجميع بـ arduino-cli وتشغيل .hex على avr8js"
            : "Compiled with arduino-cli & running on avr8js"
      );
      onUploadFirmware(componentId, { compiledHex: remote.hex });
    } else {
      // Seamless local ATmega328P machine-code generation for instant avr8js execution
      const built = buildInstantAvrProgram(sourceCode);
      setStatus(
        locale === "ar"
          ? "تم توليد تعليمات ATmega328P وتشغيلها فورًا على avr8js (الوضع المحلي)"
          : "Assembled ATmega328P machine code & running live on avr8js (local mode)"
      );
      onUploadFirmware(componentId, { compiledHex: built.hex });
    }
    setCompiling(false);
  };

  const handleWebSerialFlash = async () => {
    setFlashing(true);
    try {
      const remote = await compileSketchRemote(sourceCode);
      const hex = remote.ok && remote.hex ? remote.hex : buildInstantAvrProgram(sourceCode).hex;
      await flashHexViaWebSerial(hex, (p) => setStatus(`${p.percent}% — ${p.message}`));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setFlashing(false);
    }
  };

  return (
    <div className="vf-ide-layout">
      <div style={{ flex: 1.2, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "6px 10px",
            borderBottom: "1px solid var(--border-subtle)",
            gap: 8,
          }}
        >
          <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--text-secondary)" }}>
            sketch.ino • ATmega328P (avr8js @ 16MHz)
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="vf-btn vf-btn-primary" style={{ height: 27, fontSize: 11.5 }} onClick={handleCompileAndRun} disabled={compiling}>
              {compiling
                ? locale === "ar" ? "جاري البناء..." : "Building..."
                : locale === "ar" ? "تجميع وتشغيل (avr8js)" : "Compile & Run (avr8js)"}
            </button>
            <button className="vf-btn vf-btn-outline" style={{ height: 27, fontSize: 11.5 }} onClick={handleWebSerialFlash} disabled={flashing}>
              {locale === "ar" ? "رفع USB (WebSerial)" : "Flash USB (WebSerial)"}
            </button>
          </div>
        </div>
        <textarea
          className="vf-code-editor"
          value={sourceCode}
          onChange={(e) => onChangeCode(e.target.value)}
          spellCheck={false}
        />
        {status && (
          <div style={{ padding: "4px 10px", fontSize: 11, fontFamily: "var(--font-mono)", color: "var(--accent-cyan)", background: "#070c15", borderTop: "1px solid var(--border-subtle)" }}>
            {status}
          </div>
        )}
      </div>

      <div className="vf-serial-pane">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "6px 10px",
            borderBottom: "1px solid var(--border-subtle)",
            fontSize: 11.5,
          }}
        >
          <span style={{ fontFamily: "var(--font-mono)", color: "var(--accent-emerald)" }}>
            USART0 Serial • 9600 baud
          </span>
          <button className="vf-btn" style={{ height: 22, fontSize: 11 }} onClick={onClearSerial}>
            {locale === "ar" ? "مسح" : "Clear"}
          </button>
        </div>

        <div className="vf-serial-log">
          {serialLines.length === 0 ? (
            <div style={{ color: "#475569" }}>
              {locale === "ar" ? "// اضغط تشغيل المحاكاة لمشاهدة خرج USART0 الحقيقي..." : "// Start simulation to inspect live ATmega328P USART0 output..."}
            </div>
          ) : (
            serialLines.map((line, i) => <div key={i}>{line}</div>)
          )}
        </div>

        {mcuPins && (
          <div style={{ padding: "6px 10px", borderTop: "1px solid var(--border-subtle)", display: "flex", gap: 6, flexWrap: "wrap" }}>
            {["d13", "d12", "d11", "d10", "d9", "d8"].map((pid) => {
              const high = (mcuPins[pid] ?? 0) > 2.5;
              return (
                <span
                  key={pid}
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: 10,
                    padding: "2px 6px",
                    borderRadius: 4,
                    background: high ? "rgba(16,185,129,0.2)" : "rgba(148,163,184,0.1)",
                    color: high ? "#34d399" : "#64748b",
                  }}
                >
                  {pid.toUpperCase()}: {high ? "5V" : "0V"}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
