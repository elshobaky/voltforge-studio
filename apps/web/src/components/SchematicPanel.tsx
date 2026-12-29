import React, { useMemo } from "react";
import { COMPONENT_MANIFESTS } from "@circuit-sim/component-registry";
import {
  formatEngineering,
  generateSpiceNetlist,
  type CircuitProject,
  type ExtractedNetlist,
  type Locale,
  type SimulationSnapshot,
} from "@circuit-sim/core-schema";
import {
  buildSchematicScene,
  exportSchematicSvgString,
  renderSymbolSvgMarkup,
} from "@circuit-sim/schematic-engine";

interface SchematicPanelProps {
  project: CircuitProject;
  netlist: ExtractedNetlist;
  snapshot: SimulationSnapshot | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  locale: Locale;
}

export const SchematicPanel: React.FC<SchematicPanelProps> = ({
  project,
  netlist,
  snapshot,
  selectedId,
  onSelect,
  locale,
}) => {
  const scene = useMemo(
    () => buildSchematicScene(project, COMPONENT_MANIFESTS, netlist, snapshot),
    [project, netlist, snapshot]
  );

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="vf-schematic-pane">
      <div className="vf-pane-header">
        <span>{locale === "ar" ? "المخطط الهندسي الحي (ثنائي الاتجاه)" : "Live Bi-Directional Schematic"}</span>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            className="vf-btn vf-btn-outline"
            style={{ height: 26, fontSize: 11 }}
            onClick={() => {
              const svg = exportSchematicSvgString(project, COMPONENT_MANIFESTS, netlist, snapshot);
              downloadFile(`${project.id}.svg`, svg, "image/svg+xml");
            }}
          >
            SVG
          </button>
          <button
            className="vf-btn vf-btn-outline"
            style={{ height: 26, fontSize: 11 }}
            onClick={() => {
              const cir = generateSpiceNetlist(project, COMPONENT_MANIFESTS, netlist);
              downloadFile(`${project.id}.cir`, cir, "text/plain");
            }}
          >
            SPICE .cir
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflow: "auto", background: "#09101d", display: "grid", placeItems: "center" }}>
        <svg viewBox={`0 0 ${scene.width} ${scene.height}`} style={{ width: "100%", height: "100%" }}>
          {scene.wires.map((w, idx) => (
            <g key={idx}>
              <polyline
                points={w.points.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke={w.netId === 0 ? "#64748b" : "#38bdf8"}
                strokeWidth={1.8}
              />
              {w.voltage !== undefined && idx % 2 === 0 && (
                <text
                  x={(w.points[0].x + w.points[w.points.length - 1].x) / 2}
                  y={(w.points[0].y + w.points[w.points.length - 1].y) / 2 - 5}
                  fill="#10b981"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                  textAnchor="middle"
                >
                  {w.voltage.toFixed(2)}V
                </text>
              )}
            </g>
          ))}

          {scene.nodes.map((node) => {
            const isSel = node.comp.id === selectedId;
            let label = node.comp.designator;
            if (node.comp.params.resistance !== undefined) {
              label += ` ${formatEngineering(Number(node.comp.params.resistance))}Ω`;
            } else if (node.comp.params.capacitance !== undefined) {
              label += ` ${formatEngineering(Number(node.comp.params.capacitance))}F`;
            } else if (node.comp.params.voltage !== undefined) {
              label += ` ${node.comp.params.voltage}V`;
            }
            return (
              <g
                key={node.comp.id}
                transform={`translate(${node.x},${node.y})`}
                style={{ cursor: "pointer" }}
                onClick={() => onSelect(node.comp.id)}
              >
                {isSel && (
                  <rect
                    x={-36}
                    y={-28}
                    width={72}
                    height={56}
                    rx={6}
                    fill="rgba(16, 185, 129, 0.12)"
                    stroke="#10b981"
                    strokeDasharray="4 3"
                  />
                )}
                <g
                  transform={`rotate(${node.rotation})`}
                  dangerouslySetInnerHTML={{ __html: renderSymbolSvgMarkup(node.manifest.schematicSymbol) }}
                />
                <text
                  x={0}
                  y={-22}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
