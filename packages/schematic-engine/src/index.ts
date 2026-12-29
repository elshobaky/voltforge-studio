import {
  formatEngineering,
  type CircuitProject,
  type ComponentInstance,
  type ComponentManifest,
  type ExtractedNetlist,
  type SimulationSnapshot,
} from "@circuit-sim/core-schema";

export interface SchematicNodeLayout {
  comp: ComponentInstance;
  manifest: ComponentManifest;
  x: number;
  y: number;
  rotation: number;
  pinPositions: Record<string, { x: number; y: number; nodeId: number }>;
}

export interface SchematicWireSegment {
  netId: number;
  label: string;
  voltage?: number;
  points: Array<{ x: number; y: number }>;
}

export interface SchematicScene {
  width: number;
  height: number;
  nodes: SchematicNodeLayout[];
  wires: SchematicWireSegment[];
}

/**
 * Bi-directional Schematic Layout Engine.
 * Reads directly from the Single Source of Truth `CircuitProject` & `ExtractedNetlist`.
 * Respects user-dragged schematic coordinates when `autoPlaced === false`,
 * and auto-places newly added breadboard components in a clean grid.
 */
export function buildSchematicScene(
  project: CircuitProject,
  manifests: Record<string, ComponentManifest>,
  netlist: ExtractedNetlist,
  snapshot?: SimulationSnapshot | null
): SchematicScene {
  const nodes: SchematicNodeLayout[] = [];
  const activeComps = Object.values(project.components).filter(
    (c) => manifests[c.typeId] && manifests[c.typeId].simulationKind !== "breadboard"
  );

  let autoIdx = 0;
  for (const comp of activeComps) {
    const manifest = manifests[comp.typeId];
    const sch = comp.views.schematic;
    const x = sch ? sch.x : 110 + (autoIdx % 4) * 140;
    const y = sch ? sch.y : 100 + Math.floor(autoIdx / 4) * 120;
    const rotation = sch ? sch.rotation : 0;
    if (!sch) autoIdx++;

    const rad = (rotation * Math.PI) / 180;
    const cos = Math.round(Math.cos(rad));
    const sin = Math.round(Math.sin(rad));

    const pinPositions: Record<string, { x: number; y: number; nodeId: number }> = {};
    for (const pin of manifest.pins) {
      const [ox, oy] = pin.schematicOffset ?? [pin.gridOffset[0] * 12, pin.gridOffset[1] * 12];
      const rx = ox * cos - oy * sin;
      const ry = ox * sin + oy * cos;
      const nodeId = netlist.pinToNode[`${comp.id}:${pin.id}`] ?? 0;
      pinPositions[pin.id] = { x: x + rx, y: y + ry, nodeId };
    }

    nodes.push({ comp, manifest, x, y, rotation, pinPositions });
  }

  // Group pins by canonical Net ID and generate orthogonal schematic trunks
  const netPinPoints = new Map<number, Array<{ x: number; y: number }>>();
  for (const node of nodes) {
    for (const p of Object.values(node.pinPositions)) {
      const arr = netPinPoints.get(p.nodeId) ?? [];
      arr.push({ x: p.x, y: p.y });
      netPinPoints.set(p.nodeId, arr);
    }
  }

  const wires: SchematicWireSegment[] = [];
  for (const net of netlist.nets) {
    const pts = netPinPoints.get(net.nodeId);
    if (!pts || pts.length < 2) continue;
    // Connect pins along an orthogonal Manhattan spanning chain
    const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
    const voltage = snapshot?.nodeVoltages[net.nodeId];
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      const mid = { x: b.x, y: a.y };
      wires.push({
        netId: net.nodeId,
        label: net.label,
        voltage,
        points: a.x === b.x || a.y === b.y ? [a, b] : [a, mid, b],
      });
    }
  }

  return { width: 640, height: 380, nodes, wires };
}

/** Export a standalone, print-quality IEC/IEEE SVG schematic */
export function exportSchematicSvgString(
  project: CircuitProject,
  manifests: Record<string, ComponentManifest>,
  netlist: ExtractedNetlist,
  snapshot?: SimulationSnapshot | null
): string {
  const scene = buildSchematicScene(project, manifests, netlist, snapshot);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}" style="background:#0b1120;font-family:JetBrains Mono,monospace">`,
    `<rect x="8" y="8" width="${scene.width - 16}" height="${scene.height - 16}" fill="none" stroke="#334155" stroke-width="1.2"/>`,
    `<text x="20" y="${scene.height - 18}" fill="#94a3b8" font-size="10">${escapeXml(project.meta.title.en)} — VoltForge EDA Schematic</text>`,
  ];

  for (const w of scene.wires) {
    const pts = w.points.map((p) => `${p.x},${p.y}`).join(" ");
    const color = w.netId === 0 ? "#64748b" : "#38bdf8";
    parts.push(`<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.8"/>`);
  }

  for (const n of scene.nodes) {
    parts.push(`<g transform="translate(${n.x},${n.y}) rotate(${n.rotation})">`);
    parts.push(renderSymbolSvgMarkup(n.manifest.schematicSymbol));
    parts.push(`</g>`);
    let val = n.comp.designator;
    if (n.comp.params.resistance !== undefined) val += ` ${formatEngineering(Number(n.comp.params.resistance))}Ω`;
    if (n.comp.params.capacitance !== undefined) val += ` ${formatEngineering(Number(n.comp.params.capacitance))}F`;
    if (n.comp.params.voltage !== undefined) val += ` ${n.comp.params.voltage}V`;
    parts.push(`<text x="${n.x}" y="${n.y - 24}" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="600">${escapeXml(val)}</text>`);
  }

  parts.push(`</svg>`);
  return parts.join("\n");
}

export function renderSymbolSvgMarkup(symbol: string): string {
  switch (symbol) {
    case "resistor":
      return `<path d="M-30,0 L-18,0 L-14,-7 L-8,7 L-2,-7 L4,7 L10,-7 L16,7 L20,0 L30,0" fill="none" stroke="#e2e8f0" stroke-width="2"/>`;
    case "capacitor":
      return `<path d="M-26,0 L-4,0 M-4,-12 L-4,12 M4,-12 L4,12 M4,0 L26,0" fill="none" stroke="#e2e8f0" stroke-width="2"/>`;
    case "inductor":
      return `<path d="M-30,0 L-18,0 Q-14,-12 -10,0 Q-6,-12 -2,0 Q2,-12 6,0 Q10,-12 14,0 L30,0" fill="none" stroke="#e2e8f0" stroke-width="2"/>`;
    case "dc_source":
      return `<circle cx="0" cy="0" r="16" fill="#0f172a" stroke="#10b981" stroke-width="2"/><path d="M0,-28 L0,-16 M0,16 L0,28 M-5,-5 L5,-5 M0,-10 L0,0 M-5,7 L5,7" stroke="#10b981" stroke-width="2"/>`;
    case "ac_source":
      return `<circle cx="0" cy="0" r="16" fill="#0f172a" stroke="#eab308" stroke-width="2"/><path d="M0,-28 L0,-16 M0,16 L0,28 M-8,0 Q-4,-8 0,0 Q4,8 8,0" fill="none" stroke="#eab308" stroke-width="2"/>`;
    case "ground":
      return `<path d="M0,-14 L0,0 M-12,0 L12,0 M-8,5 L8,5 M-4,10 L4,10" stroke="#94a3b8" stroke-width="2"/>`;
    case "led":
      return `<path d="M-24,0 L-8,0 M8,0 L24,0 M-8,-10 L-8,10 L8,0 Z M8,-10 L8,10" fill="none" stroke="#f87171" stroke-width="2"/><path d="M2,-12 L10,-20 M8,-8 L16,-16" stroke="#f87171" stroke-width="1.5"/>`;
    case "diode":
      return `<path d="M-26,0 L-8,0 M8,0 L26,0 M-8,-10 L-8,10 L8,0 Z M8,-10 L8,10" fill="none" stroke="#e2e8f0" stroke-width="2"/>`;
    case "switch":
      return `<path d="M-24,0 L-10,0 L10,-10 M10,0 L24,0" fill="none" stroke="#34d399" stroke-width="2"/><circle cx="-10" cy="0" r="2.5" fill="#34d399"/><circle cx="10" cy="0" r="2.5" fill="#34d399"/>`;
    case "potentiometer":
      return `<path d="M-28,0 L-16,0 L-12,-6 L-6,6 L0,-6 L6,6 L12,-6 L16,0 L28,0 M0,-24 L0,-9 L-4,-13 M0,-9 L4,-13" fill="none" stroke="#e2e8f0" stroke-width="2"/>`;
    case "npn_bjt":
      return `<circle cx="0" cy="0" r="18" fill="none" stroke="#94a3b8" stroke-width="1.4"/><path d="M-26,0 L-6,0 M-6,-12 L-6,12 M-6,-5 L16,-18 L16,-24 M-6,5 L16,18 L16,24" fill="none" stroke="#e2e8f0" stroke-width="2"/>`;
    case "opamp":
      return `<path d="M-20,-22 L-20,22 L22,0 Z M-28,-12 L-20,-12 M-28,12 L-20,12 M22,0 L30,0" fill="#0f172a" stroke="#38bdf8" stroke-width="2"/><text x="-15" y="-9" fill="#38bdf8" font-size="9">-</text><text x="-15" y="15" fill="#38bdf8" font-size="9">+</text>`;
    case "arduino_uno":
      return `<rect x="-38" y="-48" width="76" height="96" rx="4" fill="#0e7490" stroke="#38bdf8" stroke-width="2"/><text x="0" y="4" text-anchor="middle" fill="#ffffff" font-size="10" font-weight="700">ATmega328P</text>`;
    default:
      return `<rect x="-20" y="-12" width="40" height="24" fill="none" stroke="#e2e8f0" stroke-width="1.8"/>`;
  }
}

function escapeXml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
