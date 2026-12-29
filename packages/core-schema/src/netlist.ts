import {
  findBreadboardHoleAt,
  getBreadboardHoles,
  rotateGridOffset,
} from "./breadboard";
import type {
  BomItem,
  CircuitProject,
  ComponentManifest,
  EndpointRef,
  ExtractedNet,
  ExtractedNetlist,
} from "./types";

class DisjointSet {
  private parent = new Map<string, string>();

  add(x: string): void {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
    }
  }

  find(x: string): string {
    this.add(x);
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = x;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(rb, ra);
    }
  }

  keys(): string[] {
    return Array.from(this.parent.keys());
  }
}

export function endpointToKey(ep: EndpointRef): string {
  if (ep.kind === "component_pin") {
    return `pin:${ep.componentId}:${ep.pinId}`;
  }
  return `hole:${ep.boardId}:${ep.holeId}`;
}

/**
 * Computes the world grid position of every pin on a component and automatically
 * resolves breadboard hole mounting when pins land directly on breadboard holes.
 */
export function resolvePinWorldPosition(
  compX: number,
  compY: number,
  rotation: 0 | 90 | 180 | 270,
  pinOffset: [number, number]
): [number, number] {
  const [rx, ry] = rotateGridOffset(pinOffset, rotation);
  return [compX + rx, compY + ry];
}

/**
 * Union-Find Netlist Extractor (Single Source of Truth).
 * Merges breadboard internal strips, mounted pins, wires, and shared net labels
 * into canonical electrical nodes where Node 0 is always Ground (GND).
 */
export function extractNetlist(
  project: CircuitProject,
  manifests: Record<string, ComponentManifest>
): ExtractedNetlist {
  const ds = new DisjointSet();
  const breadboards = Object.values(project.components).filter(
    (c) => manifests[c.typeId]?.simulationKind === "breadboard"
  );
  const holes = getBreadboardHoles();

  // 1. Register breadboard holes and union holes sharing the same internal copper strip
  for (const bb of breadboards) {
    const stripFirst = new Map<string, string>();
    for (const h of holes) {
      const key = `hole:${bb.id}:${h.holeId}`;
      ds.add(key);
      const existing = stripFirst.get(h.stripId);
      if (existing) {
        ds.union(existing, key);
      } else {
        stripFirst.set(h.stripId, key);
      }
    }
  }

  // 2. Register component pins and auto-mount onto breadboard holes
  const activeComponents = Object.values(project.components).filter(
    (c) => manifests[c.typeId] && manifests[c.typeId].simulationKind !== "breadboard"
  );
  const groundCandidates: string[] = [];
  const fallbackGroundCandidates: string[] = [];

  for (const comp of activeComponents) {
    const manifest = manifests[comp.typeId];
    const { x, y, rotation, mountedOn } = comp.views.breadboard;

    for (const pin of manifest.pins) {
      const pinKey = `pin:${comp.id}:${pin.id}`;
      ds.add(pinKey);

      if (manifest.simulationKind === "ground" || pin.type === "ground") {
        groundCandidates.push(pinKey);
      } else if (
        (manifest.simulationKind === "voltage_source" ||
          manifest.simulationKind === "signal_generator") &&
        pin.id === "neg"
      ) {
        fallbackGroundCandidates.push(pinKey);
      }

      // Explicit mounting map takes precedence; otherwise auto-detect by coordinate
      const explicitHole = mountedOn?.pinToHole?.[pin.id];
      if (mountedOn && explicitHole) {
        ds.union(pinKey, `hole:${mountedOn.boardId}:${explicitHole}`);
      } else {
        const [wx, wy] = resolvePinWorldPosition(x, y, rotation, pin.gridOffset);
        for (const bb of breadboards) {
          const hit = findBreadboardHoleAt(
            bb.views.breadboard.x,
            bb.views.breadboard.y,
            wx,
            wy
          );
          if (hit) {
            ds.union(pinKey, `hole:${bb.id}:${hit.holeId}`);
            break;
          }
        }
      }
    }
  }

  // 3. Union wires and net labels
  const labelRoots = new Map<string, string>();
  const wireList = Object.values(project.wires);
  for (const wire of wireList) {
    const kFrom = endpointToKey(wire.from);
    const kTo = endpointToKey(wire.to);
    ds.union(kFrom, kTo);
    if (wire.netLabel && wire.netLabel.trim().length > 0) {
      const normLabel = wire.netLabel.trim().toUpperCase();
      if (normLabel === "GND" || normLabel === "0") {
        groundCandidates.push(kFrom);
      }
      const prev = labelRoots.get(normLabel);
      if (prev) {
        ds.union(prev, kFrom);
      } else {
        labelRoots.set(normLabel, kFrom);
      }
    }
  }

  // 4. Determine canonical ground root (Node 0)
  let groundRoot: string | null = null;
  if (groundCandidates.length > 0) {
    groundRoot = ds.find(groundCandidates[0]);
    // Union all explicit ground symbols together into the same Node 0!
    for (let i = 1; i < groundCandidates.length; i++) {
      ds.union(groundCandidates[0], groundCandidates[i]);
    }
    groundRoot = ds.find(groundCandidates[0]);
  } else if (fallbackGroundCandidates.length > 0) {
    groundRoot = ds.find(fallbackGroundCandidates[0]);
  }

  // 5. Group all elements by canonical root and assign Node IDs (0 = GND, 1..N)
  const rootToPins = new Map<string, string[]>();
  const rootToHoles = new Map<string, string[]>();
  const rootToWires = new Map<string, string[]>();

  for (const key of ds.keys()) {
    const root = ds.find(key);
    if (key.startsWith("pin:")) {
      const arr = rootToPins.get(root) ?? [];
      arr.push(key.slice(4));
      rootToPins.set(root, arr);
    } else if (key.startsWith("hole:")) {
      const arr = rootToHoles.get(root) ?? [];
      arr.push(key.slice(5));
      rootToHoles.set(root, arr);
    }
  }

  for (const wire of wireList) {
    const root = ds.find(endpointToKey(wire.from));
    const arr = rootToWires.get(root) ?? [];
    arr.push(wire.id);
    rootToWires.set(root, arr);
  }

  // Only allocate node IDs for nets that touch at least one component pin or wire
  const rootToNode = new Map<string, number>();
  let nextNodeId = 1;
  if (groundRoot) {
    rootToNode.set(groundRoot, 0);
  }

  const nets: ExtractedNet[] = [];
  const pinToNode: Record<string, number> = {};
  const holeToNode: Record<string, number> = {};
  const wireToNode: Record<string, number> = {};

  const activeRoots = new Set<string>([
    ...rootToPins.keys(),
    ...rootToWires.keys(),
  ]);
  if (groundRoot) activeRoots.add(groundRoot);

  for (const root of activeRoots) {
    let nodeId = rootToNode.get(root);
    if (nodeId === undefined) {
      nodeId = nextNodeId++;
      rootToNode.set(root, nodeId);
    }
    const pinKeys = rootToPins.get(root) ?? [];
    const holeKeys = rootToHoles.get(root) ?? [];
    const wireIds = rootToWires.get(root) ?? [];

    for (const pk of pinKeys) pinToNode[pk] = nodeId;
    for (const hk of holeKeys) holeToNode[hk] = nodeId;
    for (const wid of wireIds) wireToNode[wid] = nodeId;

    nets.push({
      nodeId,
      label: nodeId === 0 ? "GND" : `N${nodeId}`,
      pinKeys,
      holeKeys,
      wireIds,
    });
  }

  nets.sort((a, b) => a.nodeId - b.nodeId);

  return {
    nodeCount: nextNodeId - 1,
    nets,
    pinToNode,
    holeToNode,
    wireToNode,
    componentIds: activeComponents.map((c) => c.id),
  };
}

/** Generate a standard SPICE (.cir) netlist compatible with ngspice & LTspice */
export function generateSpiceNetlist(
  project: CircuitProject,
  manifests: Record<string, ComponentManifest>,
  netlist: ExtractedNetlist
): string {
  const lines: string[] = [
    `* ${project.meta.title.en} — Generated by Next-Gen Circuit Simulator`,
    `* Schema v${project.schemaVersion}`,
    "",
  ];

  const getNode = (compId: string, pinId: string): number =>
    netlist.pinToNode[`${compId}:${pinId}`] ?? 0;

  let hasDiode = false;
  let hasLed = false;
  let hasNpn = false;

  for (const compId of netlist.componentIds) {
    const comp = project.components[compId];
    const m = manifests[comp.typeId];
    if (!comp || !m) continue;
    const d = comp.designator.replace(/\s+/g, "_");

    switch (m.simulationKind) {
      case "resistor":
        lines.push(`${d} ${getNode(compId, "p1")} ${getNode(compId, "p2")} ${comp.params.resistance ?? 1000}`);
        break;
      case "capacitor":
        lines.push(`${d} ${getNode(compId, "p1")} ${getNode(compId, "p2")} ${comp.params.capacitance ?? 1e-6}`);
        break;
      case "inductor":
        lines.push(`${d} ${getNode(compId, "p1")} ${getNode(compId, "p2")} ${comp.params.inductance ?? 1e-3}`);
        break;
      case "voltage_source":
        lines.push(`V_${d} ${getNode(compId, "pos")} ${getNode(compId, "neg")} DC ${comp.params.voltage ?? 5}`);
        break;
      case "signal_generator": {
        const amp = Number(comp.params.vpp ?? 5) / 2;
        const freq = Number(comp.params.frequency ?? 1000);
        const offset = Number(comp.params.offset ?? 0);
        lines.push(
          `V_${d} ${getNode(compId, "pos")} ${getNode(compId, "neg")} DC ${offset} AC ${amp} SIN(${offset} ${amp} ${freq})`
        );
        break;
      }
      case "diode":
        hasDiode = true;
        lines.push(`D_${d} ${getNode(compId, "anode")} ${getNode(compId, "cathode")} D1N4148`);
        break;
      case "led":
        hasLed = true;
        lines.push(`D_${d} ${getNode(compId, "anode")} ${getNode(compId, "cathode")} DLED`);
        break;
      case "potentiometer": {
        const total = Number(comp.params.resistance ?? 10000);
        const pos = Math.min(0.999, Math.max(0.001, Number(comp.params.wiper ?? 0.5)));
        lines.push(`R_${d}_A ${getNode(compId, "p1")} ${getNode(compId, "wiper")} ${(total * pos).toFixed(2)}`);
        lines.push(`R_${d}_B ${getNode(compId, "wiper")} ${getNode(compId, "p2")} ${(total * (1 - pos)).toFixed(2)}`);
        break;
      }
      case "switch":
      case "push_button": {
        const closed = Boolean(comp.params.closed);
        lines.push(`R_${d} ${getNode(compId, "p1")} ${getNode(compId, "p2")} ${closed ? 0.05 : 1e9}`);
        break;
      }
      case "npn_bjt":
        hasNpn = true;
        lines.push(`Q_${d} ${getNode(compId, "c")} ${getNode(compId, "b")} ${getNode(compId, "e")} Q2N2222`);
        break;
      case "opamp":
        lines.push(`E_${d} ${getNode(compId, "out")} 0 ${getNode(compId, "inp")} ${getNode(compId, "inn")} 100000`);
        break;
      case "buzzer":
        lines.push(`R_${d} ${getNode(compId, "pos")} ${getNode(compId, "neg")} ${comp.params.resistance ?? 40}`);
        break;
      default:
        break;
    }
  }

  lines.push("");
  if (hasDiode) lines.push(".model D1N4148 D(Is=2.52n N=1.752 Rs=0.568)");
  if (hasLed) lines.push(".model DLED D(Is=1e-18 N=2.0 Rs=5)");
  if (hasNpn) lines.push(".model Q2N2222 NPN(Is=14.34f Bf=255.9)");
  lines.push(".tran 10u 20m");
  lines.push(".ac dec 20 10 1Meg");
  lines.push(".end");

  return lines.join("\n");
}

/** Extract a grouped Bill of Materials (BOM) for purchasing / lab prep */
export function extractBom(
  project: CircuitProject,
  manifests: Record<string, ComponentManifest>
): BomItem[] {
  const groups = new Map<string, BomItem>();
  for (const comp of Object.values(project.components)) {
    const m = manifests[comp.typeId];
    if (!m || m.simulationKind === "ground") continue;
    const specParts: string[] = [];
    if (comp.subtypeId && m.subtypes) {
      const sub = m.subtypes.find((s) => s.id === comp.subtypeId);
      if (sub) specParts.push(sub.label.en);
    }
    if (comp.params.resistance !== undefined) specParts.push(`${formatEngineering(Number(comp.params.resistance))}Ω`);
    if (comp.params.capacitance !== undefined) specParts.push(`${formatEngineering(Number(comp.params.capacitance))}F`);
    if (comp.params.inductance !== undefined) specParts.push(`${formatEngineering(Number(comp.params.inductance))}H`);
    if (comp.params.voltage !== undefined) specParts.push(`${comp.params.voltage}V`);

    const spec = specParts.join(" · ") || "Standard";
    const key = `${comp.typeId}::${spec}`;
    const existing = groups.get(key);
    if (existing) {
      existing.quantity += 1;
      existing.designators.push(comp.designator);
    } else {
      groups.set(key, {
        typeId: comp.typeId,
        designators: [comp.designator],
        name: m.labels,
        spec,
        quantity: 1,
      });
    }
  }
  return Array.from(groups.values());
}

export function formatEngineering(val: number): string {
  const abs = Math.abs(val);
  if (abs === 0) return "0";
  if (abs >= 1e6) return `${+(val / 1e6).toPrecision(3)}M`;
  if (abs >= 1e3) return `${+(val / 1e3).toPrecision(3)}k`;
  if (abs >= 1) return `${+val.toPrecision(3)}`;
  if (abs >= 1e-3) return `${+(val * 1e3).toPrecision(3)}m`;
  if (abs >= 1e-6) return `${+(val * 1e6).toPrecision(3)}µ`;
  if (abs >= 1e-9) return `${+(val * 1e9).toPrecision(3)}n`;
  return `${+(val * 1e12).toPrecision(3)}p`;
}
