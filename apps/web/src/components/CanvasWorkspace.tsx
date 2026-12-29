import React, { useCallback, useEffect, useRef, useState } from "react";
import { Cable, MousePointer2 } from "lucide-react";
import {
  COMPONENT_MANIFESTS,
  GRID_PX,
  drawComponentOnCanvas,
  hitTestPinAt,
  voltageToColor,
} from "@circuit-sim/component-registry";
import {
  BREADBOARD_HEIGHT_UNITS,
  BREADBOARD_WIDTH_UNITS,
  findBreadboardHoleAt,
  getBreadboardHoleById,
  resolvePinWorldPosition,
  rotateGridOffset,
  type CircuitProject,
  type EndpointRef,
  type ExtractedNetlist,
  type Locale,
  type SimulationSnapshot,
  type WireInstance,
} from "@circuit-sim/core-schema";

export type InteractionMode = "select" | "wire";

interface CanvasWorkspaceProps {
  project: CircuitProject;
  netlist: ExtractedNetlist;
  snapshot: SimulationSnapshot | null;
  selectedId: string | null;
  selectedWireId: string | null;
  interactionMode: InteractionMode;
  onChangeMode: (mode: InteractionMode) => void;
  onSelect: (id: string | null) => void;
  onSelectWire: (wireId: string | null) => void;
  onMoveComponent: (compId: string, x: number, y: number) => void;
  onAddWire: (
    from: EndpointRef,
    to: EndpointRef,
    color: string,
    routing: "orthogonal_90" | "curved",
    cornerFlipped: boolean
  ) => void;
  onDropNewComponent: (typeId: string, subtypeId: string | undefined, gridX: number, gridY: number) => void;
  onToggleControl: (compId: string) => void;
  showValues: boolean;
  showHeatmap: boolean;
  wireColor: string;
  wireRouting: "orthogonal_90" | "curved";
  darkTheme: boolean;
  locale: Locale;
  overlaySlot?: React.ReactNode;
}

function getEndpointWorldPx(
  ep: EndpointRef,
  project: CircuitProject
): [number, number] | null {
  if (ep.kind === "component_pin") {
    const comp = project.components[ep.componentId];
    if (!comp) return null;
    const m = COMPONENT_MANIFESTS[comp.typeId];
    const pin = m?.pins.find((p) => p.id === ep.pinId);
    if (!pin) return null;
    const [wx, wy] = resolvePinWorldPosition(
      comp.views.breadboard.x,
      comp.views.breadboard.y,
      comp.views.breadboard.rotation,
      pin.gridOffset
    );
    return [wx * GRID_PX, wy * GRID_PX];
  } else {
    const bb = project.components[ep.boardId];
    const hole = getBreadboardHoleById(ep.holeId);
    if (!bb || !hole) return null;
    return [
      (bb.views.breadboard.x + hole.localX) * GRID_PX,
      (bb.views.breadboard.y + hole.localY) * GRID_PX,
    ];
  }
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export const CanvasWorkspace: React.FC<CanvasWorkspaceProps> = ({
  project,
  netlist,
  snapshot,
  selectedId,
  selectedWireId,
  interactionMode,
  onChangeMode,
  onSelect,
  onSelectWire,
  onMoveComponent,
  onAddWire,
  onDropNewComponent,
  onToggleControl,
  showValues,
  showHeatmap,
  wireColor,
  wireRouting,
  darkTheme,
  locale,
  overlaySlot,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 30, y: 24 });
  const [hoveredStrip, setHoveredStrip] = useState<{
    stripId: string;
    label: string;
    boardId: string;
    holeId: string;
    wx: number;
    wy: number;
  } | null>(null);
  const [wireDraft, setWireDraft] = useState<{
    from: EndpointRef;
    fromPx: [number, number];
    curPx: [number, number];
    cornerFlipped: boolean;
  } | null>(null);

  const dragRef = useRef<
    | { mode: "pan"; startClientX: number; startClientY: number; origPanX: number; origPanY: number }
    | {
        mode: "comp";
        compId: string;
        startClientX: number;
        startClientY: number;
        startGridX: number;
        startGridY: number;
        origX: number;
        origY: number;
        moved: boolean;
      }
    | null
  >(null);

  const animOffsetRef = useRef(0);

  // Cancel any active wire draft when switching back to Select mode
  useEffect(() => {
    if (interactionMode === "select" && wireDraft) {
      setWireDraft(null);
    }
  }, [interactionMode, wireDraft]);

  const screenToWorldPx = useCallback(
    (clientX: number, clientY: number): [number, number] => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return [0, 0];
      return [(clientX - rect.left - pan.x) / zoom, (clientY - rect.top - pan.y) / zoom];
    },
    [pan, zoom]
  );

  // Spacebar flips active 90° wire corner; Escape cancels wire draft
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && wireDraft) {
        setWireDraft(null);
      } else if (e.code === "Space" && wireDraft) {
        e.preventDefault();
        setWireDraft((w) => (w ? { ...w, cornerFlipped: !w.cornerFlipped } : null));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wireDraft]);

  // Fit view when project switches or canvas resizes
  const fitToView = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of Object.values(project.components)) {
      const m = COMPONENT_MANIFESTS[c.typeId];
      if (!m) continue;
      const x1 = c.views.breadboard.x * GRID_PX - 12;
      const y1 = c.views.breadboard.y * GRID_PX - 24;
      const x2 = c.views.breadboard.x * GRID_PX + m.widthUnits * GRID_PX + 12;
      const y2 = c.views.breadboard.y * GRID_PX + m.heightUnits * GRID_PX + 16;
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 44;
    const bw = maxX - minX + pad * 2;
    const bh = maxY - minY + pad * 2;
    const nextZoom = Math.max(0.45, Math.min(1.25, Math.min(rect.width / bw, rect.height / bh)));
    setZoom(nextZoom);
    setPan({
      x: (rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom,
      y: (rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom,
    });
  }, [project.components]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => fitToView());
    const el = canvasRef.current?.parentElement;
    if (!el || typeof ResizeObserver === "undefined") {
      return () => cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(() => fitToView());
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  // 60 FPS Canvas Render Loop
  useEffect(() => {
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          ctx.fillStyle = darkTheme ? "#0d131f" : "#eef2f6";
          ctx.fillRect(0, 0, rect.width, rect.height);

          ctx.translate(pan.x, pan.y);
          ctx.scale(zoom, zoom);

          // 1. Breadboards
          const allComps = Object.values(project.components);
          for (const comp of allComps) {
            const m = COMPONENT_MANIFESTS[comp.typeId];
            if (!m || m.simulationKind !== "breadboard") continue;
            drawComponentOnCanvas({
              ctx,
              comp,
              manifest: m,
              selected: comp.id === selectedId,
              hovered: false,
              showValues,
              showHeatmap,
              netlist,
              nodeVoltages: snapshot?.nodeVoltages,
              hoveredStripId: hoveredStrip?.boardId === comp.id ? hoveredStrip.stripId : null,
              darkTheme,
            });
          }

          // 2. Wires
          if (snapshot?.running) {
            animOffsetRef.current = (animOffsetRef.current + 0.65) % 24;
          }

          for (const wire of Object.values(project.wires)) {
            drawWire(
              ctx,
              wire,
              project,
              netlist,
              snapshot,
              showHeatmap,
              wire.id === selectedWireId,
              animOffsetRef.current
            );
          }

          // 3. Active components
          for (const comp of allComps) {
            const m = COMPONENT_MANIFESTS[comp.typeId];
            if (!m || m.simulationKind === "breadboard") continue;
            drawComponentOnCanvas({
              ctx,
              comp,
              manifest: m,
              telemetry: snapshot?.components[comp.id],
              selected: comp.id === selectedId,
              hovered: false,
              showValues,
              showHeatmap,
              netlist,
              nodeVoltages: snapshot?.nodeVoltages,
              darkTheme,
              mcuPins: snapshot?.mcuPins?.[comp.id],
            });
          }

          // 4. In-progress wire draft
          if (wireDraft) {
            ctx.save();
            ctx.strokeStyle = wireColor;
            ctx.lineWidth = 3;
            ctx.setLineDash([6, 4]);
            const [x1, y1] = wireDraft.fromPx;
            const [x2, y2] = wireDraft.curPx;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            if (wireRouting === "curved") {
              const cx = (x1 + x2) / 2;
              ctx.quadraticCurveTo(cx, Math.min(y1, y2) - 30, x2, y2);
            } else {
              const mx = wireDraft.cornerFlipped ? x1 : x2;
              const my = wireDraft.cornerFlipped ? y2 : y1;
              ctx.lineTo(mx, my);
              ctx.lineTo(x2, y2);
            }
            ctx.stroke();
            ctx.fillStyle = wireColor;
            ctx.beginPath();
            ctx.arc(x1, y1, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // 5. Breadboard hole hover tooltip
          if (hoveredStrip) {
            const hx = hoveredStrip.wx * GRID_PX;
            const hy = hoveredStrip.wy * GRID_PX - 18;
            const nodeId = netlist.holeToNode[`${hoveredStrip.boardId}:${hoveredStrip.holeId}`];
            const v = nodeId !== undefined ? snapshot?.nodeVoltages[nodeId] : undefined;
            const text =
              v !== undefined ? `${hoveredStrip.label} • ${v.toFixed(2)}V` : hoveredStrip.label;
            ctx.save();
            ctx.font = "600 10.5px JetBrains Mono, monospace";
            const tw = ctx.measureText(text).width;
            ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
            ctx.strokeStyle = "#10b981";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(hx - tw / 2 - 7, hy - 12, tw + 14, 18, 5);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f8fafc";
            ctx.textAlign = "center";
            ctx.fillText(text, hx, hy + 1);
            ctx.restore();
          }

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [
    project,
    netlist,
    snapshot,
    selectedId,
    selectedWireId,
    pan,
    zoom,
    showValues,
    showHeatmap,
    hoveredStrip,
    wireDraft,
    wireColor,
    wireRouting,
    darkTheme,
  ]);

  const hitTestEndpoint = (
    worldX: number,
    worldY: number
  ): { ep: EndpointRef; px: [number, number] } | null => {
    const pinHit = hitTestPinAt(worldX, worldY, project.components, COMPONENT_MANIFESTS, 0.72);
    if (pinHit) {
      return {
        ep: { kind: "component_pin", componentId: pinHit.componentId, pinId: pinHit.pinId },
        px: [pinHit.x * GRID_PX, pinHit.y * GRID_PX],
      };
    }
    for (const c of Object.values(project.components)) {
      if (COMPONENT_MANIFESTS[c.typeId]?.simulationKind !== "breadboard") continue;
      const hole = findBreadboardHoleAt(c.views.breadboard.x, c.views.breadboard.y, worldX, worldY, 0.6);
      if (hole) {
        return {
          ep: { kind: "breadboard_hole", boardId: c.id, holeId: hole.holeId },
          px: [
            (c.views.breadboard.x + hole.localX) * GRID_PX,
            (c.views.breadboard.y + hole.localY) * GRID_PX,
          ],
        };
      }
    }
    return null;
  };

  /** Rotation-aware & touch-generous component hit-test */
  const hitTestComponent = (worldX: number, worldY: number): string | null => {
    const comps = Object.values(project.components).reverse();
    for (const c of comps) {
      const m = COMPONENT_MANIFESTS[c.typeId];
      if (!m || m.simulationKind === "breadboard") continue;
      const { x: cx, y: cy, rotation } = c.views.breadboard;

      // Compute rotated bounding box from component corners and pins
      const pts: Array<[number, number]> = [
        [0, -1.1],
        [m.widthUnits, -1.1],
        [0, Math.max(m.heightUnits, 1.2)],
        [m.widthUnits, Math.max(m.heightUnits, 1.2)],
        ...m.pins.map((p) => p.gridOffset),
      ];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const pt of pts) {
        const [rx, ry] = rotateGridOffset(pt, rotation);
        minX = Math.min(minX, cx + rx);
        minY = Math.min(minY, cy + ry);
        maxX = Math.max(maxX, cx + rx);
        maxY = Math.max(maxY, cy + ry);
      }
      const pad = 0.85; // generous touch target
      if (worldX >= minX - pad && worldX <= maxX + pad && worldY >= minY - pad && worldY <= maxY + pad) {
        return c.id;
      }
    }
    return null;
  };

  const hitTestWire = (worldXPx: number, worldYPx: number): string | null => {
    const threshold = 11 / Math.max(0.5, zoom);
    for (const wire of Object.values(project.wires).reverse()) {
      const p1 = getEndpointWorldPx(wire.from, project);
      const p2 = getEndpointWorldPx(wire.to, project);
      if (!p1 || !p2) continue;
      if (wire.routingStyle === "curved") {
        const d = distToSegment(worldXPx, worldYPx, p1[0], p1[1], p2[0], p2[1]);
        if (d <= threshold * 1.4) return wire.id;
      } else {
        const mx = wire.cornerFlipped ? p1[0] : p2[0];
        const my = wire.cornerFlipped ? p2[1] : p1[1];
        const d1 = distToSegment(worldXPx, worldYPx, p1[0], p1[1], mx, my);
        const d2 = distToSegment(worldXPx, worldYPx, mx, my, p2[0], p2[1]);
        if (Math.min(d1, d2) <= threshold) return wire.id;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      setWireDraft(null);
      return;
    }
    const [wxPx, wyPx] = screenToWorldPx(e.clientX, e.clientY);
    const wx = wxPx / GRID_PX;
    const wy = wyPx / GRID_PX;

    // MODE 1: WIRE MODE — intentionally draw wires between pins & breadboard holes
    if (interactionMode === "wire") {
      const epHit = hitTestEndpoint(wx, wy);
      if (epHit && e.button === 0) {
        if (wireDraft) {
          onAddWire(wireDraft.from, epHit.ep, wireColor, wireRouting, wireDraft.cornerFlipped);
          setWireDraft(null);
        } else {
          setWireDraft({
            from: epHit.ep,
            fromPx: epHit.px,
            curPx: [wxPx, wyPx],
            cornerFlipped: false,
          });
        }
        return;
      }
      if (wireDraft) {
        setWireDraft(null);
        return;
      }
      // Allow panning on empty background in wire mode too
      dragRef.current = {
        mode: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    // MODE 2: SELECT MODE (DEFAULT!) — Components ALWAYS win over breadboard holes! Zero accidental wires!
    const compId = hitTestComponent(wx, wy);
    if (compId) {
      const comp = project.components[compId];
      const m = COMPONENT_MANIFESTS[comp.typeId];
      onSelectWire(null);
      onSelect(compId);
      if (
        snapshot?.running &&
        (m?.simulationKind === "switch" || m?.simulationKind === "push_button")
      ) {
        onToggleControl(compId);
        return;
      }
      dragRef.current = {
        mode: "comp",
        compId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startGridX: wx,
        startGridY: wy,
        origX: comp.views.breadboard.x,
        origY: comp.views.breadboard.y,
        moved: false,
      };
      return;
    }

    // Tap a wire in Select mode to inspect/recolor/delete it
    const wireId = hitTestWire(wxPx, wyPx);
    if (wireId) {
      onSelect(null);
      onSelectWire(wireId);
      return;
    }

    // Empty area tap -> deselect & pan smoothly
    onSelect(null);
    onSelectWire(null);
    dragRef.current = {
      mode: "pan",
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const [wxPx, wyPx] = screenToWorldPx(e.clientX, e.clientY);
    const wx = wxPx / GRID_PX;
    const wy = wyPx / GRID_PX;

    if (wireDraft) {
      setWireDraft((w) => (w ? { ...w, curPx: [wxPx, wyPx] } : null));
    }

    // Update breadboard hole hover strip highlight
    let foundStrip: typeof hoveredStrip = null;
    for (const c of Object.values(project.components)) {
      if (COMPONENT_MANIFESTS[c.typeId]?.simulationKind !== "breadboard") continue;
      const bx = c.views.breadboard.x;
      const by = c.views.breadboard.y;
      if (wx >= bx && wx <= bx + BREADBOARD_WIDTH_UNITS && wy >= by && wy <= by + BREADBOARD_HEIGHT_UNITS) {
        const hole = findBreadboardHoleAt(bx, by, wx, wy, 0.45);
        if (hole) {
          foundStrip = {
            stripId: hole.stripId,
            label: hole.label,
            boardId: c.id,
            holeId: hole.holeId,
            wx: bx + hole.localX,
            wy: by + hole.localY,
          };
        }
      }
    }
    setHoveredStrip(foundStrip);

    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === "pan") {
      setPan({
        x: drag.origPanX + (e.clientX - drag.startClientX),
        y: drag.origPanY + (e.clientY - drag.startClientY),
      });
    } else if (drag.mode === "comp") {
      // 7px deadzone so quick taps to edit component values never nudge it accidentally!
      const moveDist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
      if (!drag.moved && moveDist < 7) return;
      drag.moved = true;
      const nextX = Math.round(drag.origX + (wx - drag.startGridX));
      const nextY = Math.round(drag.origY + (wy - drag.startGridY));
      onMoveComponent(drag.compId, nextX, nextY);
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Math.max(0.45, Math.min(2.2, +(z * factor).toFixed(2))));
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const typeId = e.dataTransfer.getData("application/voltforge-type");
    const subtypeId = e.dataTransfer.getData("application/voltforge-subtype") || undefined;
    if (!typeId) return;
    const [wxPx, wyPx] = screenToWorldPx(e.clientX, e.clientY);
    onDropNewComponent(typeId, subtypeId, Math.round(wxPx / GRID_PX), Math.round(wyPx / GRID_PX));
  };

  return (
    <div
      className="vf-canvas-wrap"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className="vf-canvas"
        id="voltforge-canvas"
        style={{ cursor: interactionMode === "wire" ? "crosshair" : "default" }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
      />

      {/* Explicit Select vs Wire Mode Switcher (Eliminates Accidental Wires!) */}
      <div className="vf-mode-switcher" role="group" aria-label="Interaction mode">
        <button
          id="btn-mode-select"
          className={`vf-mode-btn ${interactionMode === "select" ? "active" : ""}`}
          onClick={() => onChangeMode("select")}
        >
          <MousePointer2 size={14} />
          <span>{locale === "ar" ? "تحديد وتعديل" : "Select"}</span>
        </button>
        <button
          id="btn-mode-wire"
          className={`vf-mode-btn ${interactionMode === "wire" ? "active wire" : ""}`}
          onClick={() => onChangeMode("wire")}
        >
          <Cable size={14} />
          <span>{locale === "ar" ? "رسم سلك" : "Wire"}</span>
        </button>
        {wireDraft && (
          <button
            className="vf-mode-btn"
            style={{ color: "var(--accent-crimson)" }}
            onClick={() => setWireDraft(null)}
          >
            {locale === "ar" ? "إلغاء" : "Cancel"}
          </button>
        )}
      </div>

      {/* Tinkercad-style Quick-Edit Popover Slot */}
      {overlaySlot}

      {showHeatmap && (
        <div className="vf-heatmap-legend">
          <span>-9V</span>
          <div className="vf-heatmap-bar" />
          <span>+9V</span>
        </div>
      )}

      <div className="vf-zoom-bar">
        <button className="vf-btn" onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.12).toFixed(2)))} title="Zoom In">+</button>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, padding: "0 4px", color: "var(--text-secondary)" }}>
          {Math.round(zoom * 100)}%
        </span>
        <button className="vf-btn" onClick={() => setZoom((z) => Math.max(0.45, +(z - 0.12).toFixed(2)))} title="Zoom Out">−</button>
        <button className="vf-btn" onClick={fitToView} title="Fit to screen">
          {locale === "ar" ? "احتواء" : "Fit"}
        </button>
      </div>
    </div>
  );
};

function drawWire(
  ctx: CanvasRenderingContext2D,
  wire: WireInstance,
  project: CircuitProject,
  netlist: ExtractedNetlist,
  snapshot: SimulationSnapshot | null,
  showHeatmap: boolean,
  selected: boolean,
  animOffset: number
): void {
  const p1 = getEndpointWorldPx(wire.from, project);
  const p2 = getEndpointWorldPx(wire.to, project);
  if (!p1 || !p2) return;

  const nodeId = netlist.wireToNode[wire.id];
  const nodeV = nodeId !== undefined ? snapshot?.nodeVoltages[nodeId] : undefined;
  const currentA = snapshot?.wireCurrents[wire.id] ?? 0;

  const strokeColor =
    showHeatmap && nodeV !== undefined ? voltageToColor(nodeV) : wire.color;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const drawPath = () => {
    ctx.beginPath();
    ctx.moveTo(p1[0], p1[1]);
    if (wire.routingStyle === "curved") {
      const cx = (p1[0] + p2[0]) / 2;
      const cy = Math.min(p1[1], p2[1]) - 26;
      ctx.quadraticCurveTo(cx, cy, p2[0], p2[1]);
    } else {
      const mx = wire.cornerFlipped ? p1[0] : p2[0];
      const my = wire.cornerFlipped ? p2[1] : p1[1];
      ctx.lineTo(mx, my);
      ctx.lineTo(p2[0], p2[1]);
    }
  };

  drawPath();
  ctx.strokeStyle = selected ? "#10b981" : "rgba(2, 6, 23, 0.55)";
  ctx.lineWidth = selected ? 7.5 : 5;
  ctx.stroke();

  drawPath();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  if (snapshot?.running && currentA > 0.0002) {
    drawPath();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 14]);
    ctx.lineDashOffset = -animOffset;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = strokeColor;
  ctx.beginPath();
  ctx.arc(p1[0], p1[1], 3.2, 0, Math.PI * 2);
  ctx.arc(p2[0], p2[1], 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
