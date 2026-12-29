import {
  BREADBOARD_HEIGHT_UNITS,
  BREADBOARD_WIDTH_UNITS,
  formatEngineering,
  getBreadboardHoles,
  resolvePinWorldPosition,
  type ComponentInstance,
  type ComponentManifest,
  type ComponentTelemetry,
  type ExtractedNetlist,
} from "@circuit-sim/core-schema";

export const GRID_PX = 20;

const RESISTOR_BAND_COLORS = [
  "#111827", // 0 black
  "#7c2d12", // 1 brown
  "#dc2626", // 2 red
  "#ea580c", // 3 orange
  "#eab308", // 4 yellow
  "#16a34a", // 5 green
  "#2563eb", // 6 blue
  "#7e22ce", // 7 violet
  "#64748b", // 8 grey
  "#f8fafc", // 9 white
];

/** Map voltage (-10V..+10V) to a clear engineering heatmap color */
export function voltageToColor(v: number): string {
  if (!Number.isFinite(v)) return "#64748b";
  if (Math.abs(v) < 0.08) return "#38bdf8"; // 0V neutral sky-blue
  if (v > 0) {
    const t = Math.min(1, v / 9.0);
    // Emerald (low +) -> Amber (mid +) -> Crimson (high +)
    if (t < 0.5) {
      const u = t * 2;
      const r = Math.round(34 + (245 - 34) * u);
      const g = Math.round(197 + (158 - 197) * u);
      const b = Math.round(94 + (11 - 94) * u);
      return `rgb(${r},${g},${b})`;
    } else {
      const u = (t - 0.5) * 2;
      const r = Math.round(245 + (239 - 245) * u);
      const g = Math.round(158 + (68 - 158) * u);
      const b = Math.round(11 + (68 - 11) * u);
      return `rgb(${r},${g},${b})`;
    }
  } else {
    const t = Math.min(1, Math.abs(v) / 9.0);
    const r = Math.round(56 + (29 - 56) * t);
    const g = Math.round(189 + (78 - 189) * t);
    const b = Math.round(248 + (216 - 248) * t);
    return `rgb(${r},${g},${b})`;
  }
}

function getResistorBands(resistance: number): [string, string, string, string] {
  const r = Math.max(1, Math.round(resistance));
  const exp = Math.floor(Math.log10(r));
  const sig = Math.round(r / Math.pow(10, Math.max(0, exp - 1)));
  const d1 = Math.min(9, Math.max(0, Math.floor(sig / 10)));
  const d2 = Math.min(9, Math.max(0, sig % 10));
  const mult = Math.max(0, Math.min(9, exp - 1));
  return [
    RESISTOR_BAND_COLORS[d1],
    RESISTOR_BAND_COLORS[d2],
    RESISTOR_BAND_COLORS[mult],
    "#d4af37", // 5% gold
  ];
}

export interface DrawComponentContext {
  ctx: CanvasRenderingContext2D;
  comp: ComponentInstance;
  manifest: ComponentManifest;
  telemetry?: ComponentTelemetry;
  selected: boolean;
  hovered: boolean;
  showValues: boolean;
  showHeatmap: boolean;
  netlist?: ExtractedNetlist;
  nodeVoltages?: Record<number, number>;
  hoveredStripId?: string | null;
  darkTheme: boolean;
  mcuPins?: Record<string, number>;
}

/** High-precision Canvas 2D parametric renderer for all components */
export function drawComponentOnCanvas(dc: DrawComponentContext): void {
  const { ctx, comp, manifest, telemetry, selected, showValues, darkTheme } = dc;
  const { x, y, rotation } = comp.views.breadboard;

  if (manifest.simulationKind === "breadboard") {
    drawBreadboard(dc);
    return;
  }

  ctx.save();
  ctx.translate(x * GRID_PX, y * GRID_PX);
  ctx.rotate((rotation * Math.PI) / 180);

  // Subtle selection ring (non-cliché crisp dashed technical outline)
  if (selected) {
    ctx.save();
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(
      -12,
      -18,
      Math.max(manifest.widthUnits * GRID_PX + 24, 52),
      Math.max(manifest.heightUnits * GRID_PX + 24, 42)
    );
    ctx.restore();
  }

  switch (manifest.simulationKind) {
    case "resistor":
      drawResistor(ctx, comp, telemetry);
      break;
    case "capacitor":
      drawCapacitor(ctx, comp);
      break;
    case "inductor":
      drawInductor(ctx);
      break;
    case "voltage_source":
      drawPowerSource(ctx, comp, manifest.typeId === "power.bench_psu");
      break;
    case "signal_generator":
      drawSignalGenerator(ctx, comp);
      break;
    case "ground":
      drawGround(ctx);
      break;
    case "switch":
      drawSlideSwitch(ctx, comp);
      break;
    case "push_button":
      drawPushButton(ctx, comp);
      break;
    case "potentiometer":
      drawPotentiometer(ctx, comp);
      break;
    case "led":
      drawLed(ctx, comp, manifest, telemetry);
      break;
    case "buzzer":
      drawBuzzer(ctx, telemetry);
      break;
    case "diode":
      drawDiode(ctx);
      break;
    case "npn_bjt":
      drawNpnTransistor(ctx);
      break;
    case "opamp":
      drawOpAmp(ctx);
      break;
    case "arduino_uno":
      drawArduinoUno(ctx, dc.mcuPins);
      break;
    default:
      break;
  }

  // Thermal warning / burn overlay
  if (telemetry && telemetry.burned) {
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.beginPath();
    ctx.arc(manifest.widthUnits * GRID_PX * 0.45, -4, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f97316";
    ctx.font = "bold 12px JetBrains Mono, monospace";
    ctx.textAlign = "center";
    ctx.fillText("🔥", manifest.widthUnits * GRID_PX * 0.45, 0);
    ctx.restore();
  } else if (telemetry && telemetry.tempC > 65) {
    const heat = Math.min(1, (telemetry.tempC - 65) / 85);
    ctx.save();
    ctx.fillStyle = `rgba(249, 115, 22, ${0.18 + heat * 0.35})`;
    ctx.beginPath();
    ctx.arc(manifest.widthUnits * GRID_PX * 0.45, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Draw pins
  for (const pin of manifest.pins) {
    const px = pin.gridOffset[0] * GRID_PX;
    const py = pin.gridOffset[1] * GRID_PX;
    ctx.beginPath();
    ctx.arc(px, py, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = pin.type === "power" ? "#ef4444" : pin.type === "ground" ? "#334155" : "#cbd5e1";
    ctx.fill();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();

  // Draw crisp designator & live value/telemetry pill in unrotated screen-aligned coordinates
  if (showValues) {
    const anchorX = x * GRID_PX + (manifest.widthUnits * GRID_PX) * 0.4;
    const anchorY = y * GRID_PX - 20;
    ctx.save();
    ctx.font = "600 10.5px JetBrains Mono, monospace";
    let label = comp.designator;
    if (manifest.simulationKind === "resistor") {
      label += ` ${formatEngineering(Number(comp.params.resistance ?? 330))}Ω`;
    } else if (manifest.simulationKind === "capacitor") {
      label += ` ${formatEngineering(Number(comp.params.capacitance ?? 1e-7))}F`;
    } else if (manifest.simulationKind === "voltage_source") {
      label += ` ${comp.params.voltage ?? 5}V`;
    }
    const textW = ctx.measureText(label).width;
    ctx.fillStyle = darkTheme ? "rgba(15, 23, 42, 0.86)" : "rgba(255, 255, 255, 0.92)";
    ctx.strokeStyle = darkTheme ? "rgba(148, 163, 184, 0.25)" : "rgba(15, 23, 42, 0.16)";
    ctx.lineWidth = 1;
    roundRect(ctx, anchorX - textW / 2 - 5, anchorY - 10, textW + 10, 15, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = darkTheme ? "#e2e8f0" : "#0f172a";
    ctx.textAlign = "center";
    ctx.fillText(label, anchorX, anchorY + 1);

    if (telemetry && (Math.abs(telemetry.currentA) > 1e-5 || telemetry.burned)) {
      const mA = (Math.abs(telemetry.currentA) * 1000).toFixed(1);
      const badge = telemetry.burned
        ? `BURNED ${telemetry.tempC.toFixed(0)}°C`
        : `${Math.abs(telemetry.voltageDrop).toFixed(2)}V · ${mA}mA`;
      const bw = ctx.measureText(badge).width;
      ctx.fillStyle = telemetry.burned
        ? "rgba(220, 38, 38, 0.92)"
        : telemetry.tempC > 75
          ? "rgba(234, 88, 12, 0.9)"
          : "rgba(16, 185, 129, 0.88)";
      roundRect(ctx, anchorX - bw / 2 - 5, anchorY + 7, bw + 10, 14, 4);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(badge, anchorX, anchorY + 17);
    }
    ctx.restore();
  }
}

function drawBreadboard(dc: DrawComponentContext): void {
  const { ctx, comp, showHeatmap, netlist, nodeVoltages, hoveredStripId } = dc;
  const ox = comp.views.breadboard.x * GRID_PX;
  const oy = comp.views.breadboard.y * GRID_PX;
  const w = BREADBOARD_WIDTH_UNITS * GRID_PX;
  const h = BREADBOARD_HEIGHT_UNITS * GRID_PX;

  ctx.save();
  ctx.translate(ox, oy);

  // Drop shadow & tactile white/cream ABS plastic body
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = "#f4f5f0";
  roundRect(ctx, 0, 0, w, h, 10);
  ctx.fill();
  ctx.shadowColor = "transparent";

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  roundRect(ctx, 0, 0, w, h, 10);
  ctx.stroke();

  // Power rail colored stripes
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#ef4444"; // top +
  ctx.beginPath(); ctx.moveTo(28, 10); ctx.lineTo(w - 28, 10); ctx.stroke();
  ctx.strokeStyle = "#2563eb"; // top -
  ctx.beginPath(); ctx.moveTo(28, 52); ctx.lineTo(w - 28, 52); ctx.stroke();

  ctx.strokeStyle = "#ef4444"; // bottom +
  ctx.beginPath(); ctx.moveTo(28, h - 52); ctx.lineTo(w - 28, h - 52); ctx.stroke();
  ctx.strokeStyle = "#2563eb"; // bottom -
  ctx.beginPath(); ctx.moveTo(28, h - 10); ctx.lineTo(w - 28, h - 10); ctx.stroke();

  // Center DIP channel ravine
  ctx.fillStyle = "#e2e4dc";
  ctx.fillRect(16, 9 * GRID_PX + 2, w - 32, 1.8 * GRID_PX - 4);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 9px JetBrains Mono, monospace";
  ctx.textAlign = "right";
  ctx.fillText("VOLTFORGE • BB-400", w - 24, 10 * GRID_PX + 2);

  // Row labels (a..e, f..j) and +/- symbols
  ctx.font = "600 9px JetBrains Mono, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#ef4444";
  ctx.fillText("+", 18, 1 * GRID_PX + 3);
  ctx.fillText("+", 18, 17 * GRID_PX + 3);
  ctx.fillStyle = "#2563eb";
  ctx.fillText("-", 18, 2 * GRID_PX + 3);
  ctx.fillText("-", 18, 18 * GRID_PX + 3);

  ctx.fillStyle = "#64748b";
  const rowsUpper = ["a", "b", "c", "d", "e"];
  const rowsLower = ["f", "g", "h", "i", "j"];
  rowsUpper.forEach((r, i) => {
    ctx.fillText(r, 18, (4 + i) * GRID_PX + 3);
    ctx.fillText(r, w - 18, (4 + i) * GRID_PX + 3);
  });
  rowsLower.forEach((r, i) => {
    ctx.fillText(r, 18, (11 + i) * GRID_PX + 3);
    ctx.fillText(r, w - 18, (11 + i) * GRID_PX + 3);
  });

  // Column numbers (1, 5, 10, 15, 20, 25, 30)
  for (const col of [1, 5, 10, 15, 20, 25, 30]) {
    const cx = (1 + col) * GRID_PX;
    ctx.fillText(String(col), cx, 3.25 * GRID_PX);
    ctx.fillText(String(col), cx, 16.1 * GRID_PX);
  }

  // Holes + hover strip highlight + live voltage heatmap
  const holes = getBreadboardHoles();
  for (const hole of holes) {
    const hx = hole.localX * GRID_PX;
    const hy = hole.localY * GRID_PX;
    const isHoveredStrip = hoveredStripId && hole.stripId === hoveredStripId;

    let fill = "#27303f";
    if (isHoveredStrip) {
      fill = "#10b981";
    } else if (showHeatmap && netlist && nodeVoltages) {
      const nodeId = netlist.holeToNode[`${comp.id}:${hole.holeId}`];
      if (nodeId !== undefined) {
        fill = voltageToColor(nodeVoltages[nodeId] ?? 0);
      }
    }

    ctx.fillStyle = isHoveredStrip ? "rgba(16, 185, 129, 0.22)" : "transparent";
    if (isHoveredStrip) {
      ctx.fillRect(hx - 7, hy - 7, 14, 14);
    }

    ctx.fillStyle = fill;
    roundRect(ctx, hx - 3.6, hy - 3.6, 7.2, 7.2, 1.4);
    ctx.fill();
  }

  ctx.restore();
}

function drawResistor(ctx: CanvasRenderingContext2D, comp: ComponentInstance, tel?: ComponentTelemetry): void {
  const len = 4 * GRID_PX;
  // Leads
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();

  // Body
  const isMetal = comp.subtypeId === "metal_05w";
  const isCement = comp.subtypeId === "cement_5w";
  ctx.fillStyle = tel?.burned ? "#3f3f46" : isCement ? "#f1f5f9" : isMetal ? "#60a5fa" : "#e5c294";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 1.2;
  roundRect(ctx, 16, -9, len - 32, 18, isCement ? 3 : 6);
  ctx.fill();
  ctx.stroke();

  // 4-Band Color Code
  if (!isCement) {
    const bands = getResistorBands(Number(comp.params.resistance ?? 330));
    const xs = [24, 33, 42, 54];
    bands.forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.fillRect(xs[idx], -8.5, 4.5, 17);
    });
  }
}

function drawCapacitor(ctx: CanvasRenderingContext2D, comp: ComponentInstance): void {
  const len = 4 * GRID_PX;
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();

  const isElec = comp.subtypeId === "electrolytic";
  ctx.fillStyle = isElec ? "#1d4ed8" : comp.subtypeId === "film" ? "#15803d" : "#d97706";
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.3;
  if (isElec) {
    roundRect(ctx, 22, -14, 36, 28, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(48, -13, 8, 26);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px JetBrains Mono";
    ctx.fillText("+", 28, 4);
  } else {
    ctx.beginPath();
    ctx.ellipse(len / 2, 0, 15, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawInductor(ctx: CanvasRenderingContext2D): void {
  const len = 4 * GRID_PX;
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(14, 0); ctx.moveTo(len - 14, 0); ctx.lineTo(len, 0); ctx.stroke();

  ctx.strokeStyle = "#b45309";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.arc(20 + i * 13, 0, 6.5, Math.PI, 0, false);
  }
  ctx.stroke();
}

function drawPowerSource(ctx: CanvasRenderingContext2D, comp: ComponentInstance, isPsu: boolean): void {
  const v = Number(comp.params.voltage ?? 9);
  if (isPsu) {
    ctx.fillStyle = "#1e293b";
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 1.6;
    roundRect(ctx, 0, 0, 90, 74, 8);
    ctx.fill();
    ctx.stroke();
    // Digital LCD readout
    ctx.fillStyle = "#064e3b";
    roundRect(ctx, 10, 10, 70, 26, 4);
    ctx.fill();
    ctx.fillStyle = "#34d399";
    ctx.font = "bold 14px JetBrains Mono, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${v.toFixed(1)} V`, 45, 28);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 9px JetBrains Mono";
    ctx.fillText("BENCH PSU", 45, 52);
    // Terminals
    ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(20, 74); ctx.lineTo(20, 80); ctx.stroke();
    ctx.strokeStyle = "#64748b";
    ctx.beginPath(); ctx.moveTo(60, 74); ctx.lineTo(60, 80); ctx.stroke();
  } else {
    // 9V Battery graphic
    ctx.fillStyle = "#111827";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1.5;
    roundRect(ctx, 4, 8, 56, 94, 7);
    ctx.fill();
    ctx.stroke();
    // Gold top cap
    ctx.fillStyle = "#d97706";
    roundRect(ctx, 4, 8, 56, 26, 6);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px JetBrains Mono, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${v}V`, 32, 64);
    ctx.font = "600 8px JetBrains Mono";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("ALKALINE", 32, 82);
    // Snap posts
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(16, 0, 8, 8);
    ctx.fillRect(36, 0, 8, 8);
    ctx.fillStyle = "#fef2f2";
    ctx.font = "bold 10px monospace";
    ctx.fillText("+", 20, 24);
    ctx.fillText("-", 40, 24);
  }
}

function drawSignalGenerator(ctx: CanvasRenderingContext2D, comp: ComponentInstance): void {
  ctx.fillStyle = "#0f172a";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.6;
  roundRect(ctx, 0, 0, 100, 76, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#082f49";
  roundRect(ctx, 8, 8, 84, 34, 4);
  ctx.fill();

  // Mini sine preview
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i <= 70; i++) {
    const px = 14 + i;
    const py = 25 - Math.sin((i / 70) * Math.PI * 4) * 9;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 9.5px JetBrains Mono";
  ctx.textAlign = "center";
  ctx.fillText(`${formatEngineering(Number(comp.params.frequency ?? 1000))}Hz · ${comp.params.vpp ?? 5}Vpp`, 50, 58);

  // Terminals
  ctx.strokeStyle = "#eab308"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(20, 76); ctx.lineTo(20, 80); ctx.stroke();
  ctx.strokeStyle = "#64748b";
  ctx.beginPath(); ctx.moveTo(80, 76); ctx.lineTo(80, 80); ctx.stroke();
}

function drawGround(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(0, 14);
  ctx.moveTo(-12, 14); ctx.lineTo(12, 14);
  ctx.moveTo(-8, 19); ctx.lineTo(8, 19);
  ctx.moveTo(-4, 24); ctx.lineTo(4, 24);
  ctx.stroke();
}

function drawSlideSwitch(ctx: CanvasRenderingContext2D, comp: ComponentInstance): void {
  const closed = Boolean(comp.params.closed);
  ctx.fillStyle = "#334155";
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 1.4;
  roundRect(ctx, -4, -12, 48, 24, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = closed ? "#10b981" : "#64748b";
  roundRect(ctx, closed ? 20 : 2, -8, 18, 16, 3);
  ctx.fill();
}

function drawPushButton(ctx: CanvasRenderingContext2D, comp: ComponentInstance): void {
  const closed = Boolean(comp.params.closed);
  ctx.fillStyle = "#cbd5e1";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 1.4;
  roundRect(ctx, -2, -16, 44, 32, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = closed ? "#10b981" : "#1e293b";
  ctx.beginPath();
  ctx.arc(20, 0, closed ? 9 : 11, 0, Math.PI * 2);
  ctx.fill();
}

function drawPotentiometer(ctx: CanvasRenderingContext2D, comp: ComponentInstance): void {
  const wiper = Number(comp.params.wiper ?? 0.5);
  ctx.fillStyle = "#1e3a8a";
  ctx.strokeStyle = "#60a5fa";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(20, -14, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Knob indicator angle (-135 deg to +135 deg)
  const angle = (-135 + wiper * 270) * (Math.PI / 180) - Math.PI / 2;
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(20, -14);
  ctx.lineTo(20 + Math.cos(angle) * 13, -14 + Math.sin(angle) * 13);
  ctx.stroke();

  // 3 pins down
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(6, -6);
  ctx.moveTo(20, 0); ctx.lineTo(20, -2);
  ctx.moveTo(40, 0); ctx.lineTo(34, -6);
  ctx.stroke();
}

function drawLed(
  ctx: CanvasRenderingContext2D,
  comp: ComponentInstance,
  manifest: ComponentManifest,
  tel?: ComponentTelemetry
): void {
  const subtype = manifest.subtypes?.find((s) => s.id === comp.subtypeId);
  const baseColor = subtype?.color ?? "#ef4444";
  const brightness = tel && !tel.burned ? Math.max(0, Math.min(1.4, tel.currentA / 0.018)) : 0;

  // Legs
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(4, -12);
  ctx.moveTo(20, 0); ctx.lineTo(16, -12);
  ctx.stroke();

  // Radiance glow when lit
  if (brightness > 0.05) {
    const grad = ctx.createRadialGradient(10, -22, 2, 10, -22, 24 + brightness * 14);
    grad.addColorStop(0, baseColor);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.globalAlpha = Math.min(0.85, brightness * 0.75);
    ctx.beginPath();
    ctx.arc(10, -22, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // 5mm Dome
  ctx.fillStyle = tel?.burned ? "#27272a" : baseColor;
  ctx.globalAlpha = tel?.burned ? 1 : 0.45 + Math.min(0.55, brightness * 0.55);
  ctx.beginPath();
  ctx.arc(10, -22, 12, Math.PI, 0);
  ctx.lineTo(22, -10);
  ctx.lineTo(-2, -10);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Specular highlight
  if (!tel?.burned) {
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.beginPath();
    ctx.ellipse(6, -24, 2.5, 5, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBuzzer(ctx: CanvasRenderingContext2D, tel?: ComponentTelemetry): void {
  const active = tel && Math.abs(tel.voltageDrop) > 1.2;
  ctx.fillStyle = "#18181b";
  ctx.strokeStyle = active ? "#10b981" : "#52525b";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(20, -16, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#3f3f46";
  ctx.beginPath();
  ctx.arc(20, -16, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawDiode(ctx: CanvasRenderingContext2D): void {
  const len = 4 * GRID_PX;
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();

  ctx.fillStyle = "#18181b";
  roundRect(ctx, 20, -8, 40, 16, 3);
  ctx.fill();
  // Cathode silver band
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(51, -8, 5, 16);
}

function drawNpnTransistor(ctx: CanvasRenderingContext2D): void {
  // TO-92 package
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(6, -12);
  ctx.moveTo(20, 0); ctx.lineTo(20, -12);
  ctx.moveTo(40, 0); ctx.lineTo(34, -12);
  ctx.stroke();

  ctx.fillStyle = "#18181b";
  ctx.strokeStyle = "#52525b";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(20, -16, 16, Math.PI, 0);
  ctx.lineTo(36, -10);
  ctx.lineTo(4, -10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 8px JetBrains Mono";
  ctx.textAlign = "center";
  ctx.fillText("C  B  E", 20, -14);
}

function drawOpAmp(ctx: CanvasRenderingContext2D): void {
  // DIP-8 IC straddling breadboard ravine
  ctx.fillStyle = "#18181b";
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 1.4;
  roundRect(ctx, 4, 4, 72, 52, 4);
  ctx.fill();
  ctx.stroke();

  // Pin-1 notch
  ctx.fillStyle = "#334155";
  ctx.beginPath();
  ctx.arc(4, 30, 6, -Math.PI / 2, Math.PI / 2);
  ctx.fill();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 10px JetBrains Mono";
  ctx.textAlign = "center";
  ctx.fillText("LM741", 40, 33);
}

function drawArduinoUno(ctx: CanvasRenderingContext2D, mcuPins?: Record<string, number>): void {
  const w = 12 * GRID_PX;
  const h = 14 * GRID_PX;

  // Classic Teal PCB
  ctx.fillStyle = "#0e7490";
  ctx.strokeStyle = "#155e75";
  ctx.lineWidth = 2;
  roundRect(ctx, 0, 0, w, h, 8);
  ctx.fill();
  ctx.stroke();

  // USB-B silver port & DC jack
  ctx.fillStyle = "#cbd5e1";
  roundRect(ctx, -10, 26, 36, 44, 3);
  ctx.fill();
  ctx.fillStyle = "#1e293b";
  roundRect(ctx, -8, h - 62, 34, 32, 3);
  ctx.fill();

  // ATmega328P DIP-28 chip
  ctx.fillStyle = "#18181b";
  roundRect(ctx, 64, 96, 46, 126, 3);
  ctx.fill();
  ctx.save();
  ctx.translate(88, 159);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 9px JetBrains Mono";
  ctx.textAlign = "center";
  ctx.fillText("ATMEGA328P-PU", 0, 3);
  ctx.restore();

  // Branding
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 13px JetBrains Mono";
  ctx.textAlign = "left";
  ctx.fillText("ARDUINO", 42, 42);
  ctx.font = "600 10px JetBrains Mono";
  ctx.fillStyle = "#cffafe";
  ctx.fillText("UNO R3 • avr8js", 42, 57);

  // Onboard L LED (Pin 13) & PWR LED
  const d13High = (mcuPins?.d13 ?? 0) > 2.5;
  ctx.fillStyle = "#22c55e";
  ctx.beginPath(); ctx.arc(150, 42, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = d13High ? "#facc15" : "#422006";
  ctx.beginPath(); ctx.arc(150, 62, 4.5, 0, Math.PI * 2); ctx.fill();
  if (d13High) {
    ctx.fillStyle = "rgba(250, 204, 21, 0.35)";
    ctx.beginPath(); ctx.arc(150, 62, 11, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#e0f2fe";
  ctx.font = "600 8px JetBrains Mono";
  ctx.fillText("ON", 160, 45);
  ctx.fillText("L13", 160, 65);

  // Right black pin header strip + labels
  ctx.fillStyle = "#0f172a";
  roundRect(ctx, w - 22, 26, 22, 212, 3);
  ctx.fill();

  const headerLabels: Array<[string, number]> = [
    ["D13", 2], ["D12", 3], ["D11", 4], ["D10", 5], ["D9", 6], ["D8", 7], ["5V", 10], ["GND", 11],
  ];
  ctx.fillStyle = "#f8fafc";
  ctx.font = "600 9px JetBrains Mono";
  ctx.textAlign = "right";
  for (const [lbl, row] of headerLabels) {
    ctx.fillText(lbl, w - 28, row * GRID_PX + 3);
  }
}

export function hitTestPinAt(
  worldX: number,
  worldY: number,
  components: Record<string, ComponentInstance>,
  manifests: Record<string, ComponentManifest>,
  radiusUnits = 0.55
): { componentId: string; pinId: string; x: number; y: number } | null {
  for (const comp of Object.values(components)) {
    const m = manifests[comp.typeId];
    if (!m || m.simulationKind === "breadboard") continue;
    const { x, y, rotation } = comp.views.breadboard;
    for (const pin of m.pins) {
      const [px, py] = resolvePinWorldPosition(x, y, rotation, pin.gridOffset);
      if (Math.hypot(px - worldX, py - worldY) <= radiusUnits) {
        return { componentId: comp.id, pinId: pin.id, x: px, y: py };
      }
    }
  }
  return null;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
