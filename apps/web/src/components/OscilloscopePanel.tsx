import React, { useEffect, useRef, useState } from "react";
import { formatEngineering, type BodePoint, type Locale, type SimulationSnapshot } from "@circuit-sim/core-schema";

interface OscilloscopePanelProps {
  snapshot: SimulationSnapshot | null;
  bodePoints: BodePoint[];
  onRunBode: (fStart: number, fStop: number) => void;
  locale: Locale;
}

export const OscilloscopePanel: React.FC<OscilloscopePanelProps> = ({
  snapshot,
  bodePoints,
  onRunBode,
  locale,
}) => {
  const [subTab, setSubTab] = useState<"scope" | "bode">("scope");
  const [vPerDiv, setVPerDiv] = useState(2);
  const [showCh1, setShowCh1] = useState(true);
  const [showCh2, setShowCh2] = useState(true);
  const [fStart, setFStart] = useState(10);
  const [fStop, setFStop] = useState(100000);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bodeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const ch1 = snapshot?.scopeCh1 ?? [];
  const ch2 = snapshot?.scopeCh2 ?? [];

  const stats = (arr: number[]) => {
    if (arr.length === 0) return { min: 0, max: 0, vpp: 0 };
    let min = Infinity, max = -Infinity;
    for (const v of arr) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return { min, max, vpp: max - min };
  };
  const s1 = stats(ch1);
  const s2 = stats(ch2);

  // Draw 2-Channel Digital Storage Oscilloscope
  useEffect(() => {
    if (subTab !== "scope") return;
    const canvas = scopeCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;

    ctx.fillStyle = "#060b14";
    ctx.fillRect(0, 0, w, h);

    // Graticule (8 vertical x 10 horizontal divisions)
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 10; i++) {
      const gx = (i / 10) * w;
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (let j = 1; j < 8; j++) {
      const gy = (j / 8) * h;
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }
    // Center 0V axis
    ctx.strokeStyle = "rgba(148, 163, 184, 0.34)";
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    // Find rising-edge trigger index on CH1 for rock-steady waveform lock
    let trigIdx = 0;
    const mid = (s1.min + s1.max) / 2;
    if (s1.vpp > 0.05) {
      for (let i = 1; i < Math.floor(ch1.length * 0.45); i++) {
        if (ch1[i - 1] <= mid && ch1[i] > mid) {
          trigIdx = i;
          break;
        }
      }
    }

    const drawTrace = (data: number[], color: string) => {
      if (data.length < 2) return;
      const visibleCount = Math.max(2, data.length - trigIdx);
      const pxPerVolt = h / (8 * vPerDiv);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < visibleCount; i++) {
        const x = (i / (visibleCount - 1)) * w;
        const y = h / 2 - data[trigIdx + i] * pxPerVolt;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    if (showCh1) drawTrace(ch1, "#facc15");
    if (showCh2) drawTrace(ch2, "#22d3ee");

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 10px JetBrains Mono";
    ctx.fillText(`0V`, 6, h / 2 - 4);
    ctx.fillText(`${vPerDiv}V/div`, 6, 14);
  }, [subTab, ch1, ch2, vPerDiv, showCh1, showCh2, s1.min, s1.max, s1.vpp]);

  // Draw Native Rust/WASM Bode Plot (Magnitude dB + Phase deg)
  useEffect(() => {
    if (subTab !== "bode") return;
    const canvas = bodeCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;

    ctx.fillStyle = "#060b14";
    ctx.fillRect(0, 0, w, h);

    const padL = 44, padR = 44, padT = 16, padB = 22;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Decade grid
    const minLog = Math.log10(Math.max(0.1, fStart));
    const maxLog = Math.log10(Math.max(fStart * 2, fStop));
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    for (let dec = Math.ceil(minLog); dec <= Math.floor(maxLog); dec++) {
      const x = padL + ((dec - minLog) / (maxLog - minLog)) * plotW;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.font = "600 9.5px JetBrains Mono";
      ctx.textAlign = "center";
      ctx.fillText(`${formatEngineering(Math.pow(10, dec))}Hz`, x, h - 6);
    }

    // Horizontal dB lines (+20, 0, -20, -40)
    const dbMin = -45, dbMax = 20;
    for (const db of [20, 0, -3, -20, -40]) {
      const y = padT + ((dbMax - db) / (dbMax - dbMin)) * plotH;
      ctx.strokeStyle = db === -3 ? "rgba(245, 158, 11, 0.45)" : "rgba(148, 163, 184, 0.16)";
      ctx.setLineDash(db === -3 ? [4, 4] : []);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = db === -3 ? "#f59e0b" : "#94a3b8";
      ctx.textAlign = "right";
      ctx.fillText(`${db}dB`, padL - 6, y + 3);
    }

    if (bodePoints.length < 2) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 12px IBM Plex Sans Arabic, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        locale === "ar"
          ? "اضغط «تشغيل مسح Bode» لحساب الاستجابة الترددية (Rust/WASM AC Sweep)"
          : "Click «Run Bode Sweep» to compute exact frequency response in Rust/WASM",
        w / 2,
        h / 2
      );
      return;
    }

    // Plot Magnitude (emerald) & Phase (cyan)
    let cutoffPt: BodePoint | null = null;
    const baseDb = bodePoints[0].magnitudeDb;
    const targetDb = baseDb - 3.0103;

    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    bodePoints.forEach((pt, idx) => {
      const x = padL + ((Math.log10(pt.freqHz) - minLog) / (maxLog - minLog)) * plotW;
      const clampedDb = Math.max(dbMin, Math.min(dbMax, pt.magnitudeDb));
      const y = padT + ((dbMax - clampedDb) / (dbMax - dbMin)) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      if (!cutoffPt && idx > 0 && pt.magnitudeDb <= targetDb && bodePoints[idx - 1].magnitudeDb > targetDb) {
        const prev = bodePoints[idx - 1];
        const frac = (prev.magnitudeDb - targetDb) / Math.max(1e-6, prev.magnitudeDb - pt.magnitudeDb);
        const logFc = Math.log10(prev.freqHz) + frac * (Math.log10(pt.freqHz) - Math.log10(prev.freqHz));
        cutoffPt = {
          freqHz: Math.pow(10, logFc),
          magnitudeDb: targetDb,
          phaseDeg: prev.phaseDeg + frac * (pt.phaseDeg - prev.phaseDeg),
        };
      }
    });
    ctx.stroke();

    // Phase trace (-180..+180 deg)
    ctx.strokeStyle = "rgba(34, 211, 238, 0.72)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    bodePoints.forEach((pt, idx) => {
      const x = padL + ((Math.log10(pt.freqHz) - minLog) / (maxLog - minLog)) * plotW;
      const y = padT + ((180 - pt.phaseDeg) / 360) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    if (cutoffPt) {
      const cp = cutoffPt as BodePoint;
      const cx = padL + ((Math.log10(cp.freqHz) - minLog) / (maxLog - minLog)) * plotW;
      const cy = padT + ((dbMax - Math.max(dbMin, Math.min(dbMax, cp.magnitudeDb))) / (dbMax - dbMin)) * plotH;
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = "bold 10.5px JetBrains Mono";
      ctx.textAlign = "left";
      ctx.fillText(`fc ≈ ${formatEngineering(cp.freqHz)}Hz (-3dB)`, cx + 8, cy - 6);
    }
  }, [subTab, bodePoints, fStart, fStop, locale]);

  return (
    <div className="vf-scope-layout">
      <div className="vf-scope-screen">
        {subTab === "scope" ? (
          <canvas ref={scopeCanvasRef} style={{ width: "100%", height: "100%", display: "block" }} />
        ) : (
          <canvas ref={bodeCanvasRef} style={{ width: "100%", height: "100%", display: "block" }} />
        )}
      </div>

      <div className="vf-scope-controls">
        <div className="vf-pill-bar" style={{ justifyContent: "space-between" }}>
          <button
            className={`vf-btn ${subTab === "scope" ? "active" : ""}`}
            style={{ flex: 1, height: 26 }}
            onClick={() => setSubTab("scope")}
          >
            DSO-2C
          </button>
          <button
            className={`vf-btn ${subTab === "bode" ? "active" : ""}`}
            style={{ flex: 1, height: 26 }}
            onClick={() => {
              setSubTab("bode");
              onRunBode(fStart, fStop);
            }}
          >
            Bode (AC)
          </button>
        </div>

        {subTab === "scope" ? (
          <>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                className={`vf-chip ${showCh1 ? "active" : ""}`}
                style={{ flex: 1, borderColor: showCh1 ? "#facc15" : undefined, color: showCh1 ? "#facc15" : undefined }}
                onClick={() => setShowCh1((v) => !v)}
              >
                CH1: {s1.vpp.toFixed(2)}Vpp
              </button>
              <button
                className={`vf-chip ${showCh2 ? "active" : ""}`}
                style={{ flex: 1, borderColor: showCh2 ? "#22d3ee" : undefined, color: showCh2 ? "#22d3ee" : undefined }}
                onClick={() => setShowCh2((v) => !v)}
              >
                CH2: {s2.vpp.toFixed(2)}Vpp
              </button>
            </div>

            <div className="vf-field">
              <div className="vf-field-row">
                <span style={{ color: "var(--text-secondary)" }}>V/div</span>
                <span style={{ fontFamily: "var(--font-mono)" }}>{vPerDiv} V</span>
              </div>
              <div className="vf-chip-row">
                {[0.5, 1, 2, 5].map((v) => (
                  <button
                    key={v}
                    className={`vf-chip ${vPerDiv === v ? "active" : ""}`}
                    onClick={() => setVPerDiv(v)}
                  >
                    {v}V
                  </button>
                ))}
              </div>
            </div>

            <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              <div>CH1 Max: {s1.max.toFixed(2)}V</div>
              <div>CH2 Max: {s2.max.toFixed(2)}V</div>
              <div>Fs: {formatEngineering(snapshot?.scopeSampleRateHz ?? 0)}Hz</div>
            </div>
          </>
        ) : (
          <>
            <div className="vf-field">
              <label style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                {locale === "ar" ? "بداية التردد (Hz)" : "Start Freq (Hz)"}
              </label>
              <input
                className="vf-input"
                type="number"
                value={fStart}
                onChange={(e) => setFStart(Number(e.target.value) || 10)}
              />
            </div>
            <div className="vf-field">
              <label style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                {locale === "ar" ? "نهاية التردد (Hz)" : "Stop Freq (Hz)"}
              </label>
              <input
                className="vf-input"
                type="number"
                value={fStop}
                onChange={(e) => setFStop(Number(e.target.value) || 100000)}
              />
            </div>
            <button
              className="vf-btn vf-btn-primary"
              style={{ width: "100%" }}
              onClick={() => onRunBode(fStart, fStop)}
            >
              {locale === "ar" ? "تشغيل مسح Bode (WASM)" : "Run Bode Sweep (WASM)"}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
