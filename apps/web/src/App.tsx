import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Cpu,
  Download,
  FileCode2,
  Flame,
  FolderOpen,
  Layers,
  Moon,
  Pause,
  Play,
  Plus,
  Redo2,
  SlidersHorizontal,
  Square,
  StepForward,
  Sun,
  Undo2,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import {
  CATEGORY_LABELS,
  COMPONENT_MANIFESTS,
  COMPONENT_MANIFESTS_LIST,
} from "@circuit-sim/component-registry";
import {
  PRESET_CIRCUITS,
  extractBom,
  extractNetlist,
  generateSpiceNetlist,
  type BodePoint,
  type CircuitProject,
  type ComponentCategory,
  type ComponentInstance,
  type EndpointRef,
  type Locale,
  type SimulationSnapshot,
} from "@circuit-sim/core-schema";
import { ArduinoIdePanel } from "./components/ArduinoIdePanel";
import { CanvasWorkspace, type InteractionMode } from "./components/CanvasWorkspace";
import { ComponentThumbnail } from "./components/ComponentThumbnail";
import { InspectorPanel } from "./components/InspectorPanel";
import { OscilloscopePanel } from "./components/OscilloscopePanel";
import { QuickEditCard } from "./components/QuickEditCard";
import { SchematicPanel } from "./components/SchematicPanel";

const WIRE_COLORS = ["#ef4444", "#22c55e", "#eab308", "#38bdf8", "#f97316", "#1e293b"];

function cloneProject(p: CircuitProject): CircuitProject {
  return JSON.parse(JSON.stringify(p)) as CircuitProject;
}

export const App: React.FC = () => {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth <= 860 : false
  );
  const [mobileSheet, setMobileSheet] = useState<"none" | "library" | "inspector" | "lab" | "tools">("none");

  const [locale, setLocale] = useState<Locale>("ar");
  const [darkTheme, setDarkTheme] = useState(true);
  const [project, setProject] = useState<CircuitProject>(() => cloneProject(PRESET_CIRCUITS[0]));
  const [historyPast, setHistoryPast] = useState<CircuitProject[]>([]);
  const [historyFuture, setHistoryFuture] = useState<CircuitProject[]>([]);

  const [interactionMode, setInteractionMode] = useState<InteractionMode>("select");
  const [selectedId, setSelectedId] = useState<string | null>("r1");
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [quickCardOpen, setQuickCardOpen] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 860 : true
  );
  const [showSchematic, setShowSchematic] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 860 : true
  );
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showValues, setShowValues] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [wireColor, setWireColor] = useState("#22c55e");
  const [wireRouting, setWireRouting] = useState<"orthogonal_90" | "curved">("orthogonal_90");

  const [drawerOpen, setDrawerOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 860 : true
  );
  const [drawerTab, setDrawerTab] = useState<"scope" | "arduino" | "spice" | "bom">("scope");
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [cardSubtypes, setCardSubtypes] = useState<Record<string, string>>({});

  const [wasmReady, setWasmReady] = useState(false);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [bodePoints, setBodePoints] = useState<BodePoint[]>([]);
  const [serialLines, setSerialLines] = useState<string[]>([]);

  const workerRef = useRef<Worker | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscNodeRef = useRef<OscillatorNode | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 860px)");
    const onChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      if (e.matches) {
        setShowSchematic(false);
        setMobileSheet("none");
      }
    };
    setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Sync HTML dir/lang and theme
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", darkTheme ? "dark" : "light");
  }, [darkTheme]);

  // Derived Union-Find Netlist (Single Source of Truth)
  const netlist = useMemo(() => extractNetlist(project, COMPONENT_MANIFESTS), [project]);

  // Boot Rust/WASM Simulation Web Worker once
  useEffect(() => {
    const worker = new Worker(new URL("./worker/sim.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;

    worker.onmessage = (ev) => {
      const msg = ev.data;
      if (msg.type === "READY") {
        setWasmReady(true);
        worker.postMessage({ type: "LOAD_PROJECT", project });
      } else if (msg.type === "SNAPSHOT") {
        const snap = msg.snapshot as SimulationSnapshot;
        setSnapshot(snap);
        if (snap.serialOutput && snap.serialOutput.length > 0) {
          setSerialLines((prev) => [...prev.slice(-120), ...snap.serialOutput!]);
        }
      } else if (msg.type === "BODE_RESULT") {
        setBodePoints(msg.points as BodePoint[]);
      }
    };

    worker.postMessage({ type: "INIT", wasmUrl: "/wasm/solver_wasm.wasm" });

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync project topology changes into the Rust/WASM worker
  useEffect(() => {
    if (!wasmReady || !workerRef.current) return;
    workerRef.current.postMessage({ type: "LOAD_PROJECT", project });
  }, [project, wasmReady]);

  // Web Audio Buzzer synthesizer
  useEffect(() => {
    if (!soundEnabled || !snapshot?.running) {
      if (oscNodeRef.current) {
        try { oscNodeRef.current.stop(); } catch { /* noop */ }
        oscNodeRef.current = null;
      }
      return;
    }
    let activeFreq = 0;
    for (const [cid, tel] of Object.entries(snapshot.components)) {
      const comp = project.components[cid];
      if (comp && COMPONENT_MANIFESTS[comp.typeId]?.simulationKind === "buzzer" && Math.abs(tel.voltageDrop) > 1.2) {
        activeFreq = Number(comp.params.toneHz ?? 2048);
        break;
      }
    }
    if (activeFreq > 0) {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContext();
      }
      if (!oscNodeRef.current) {
        const ctx = audioCtxRef.current;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        osc.frequency.value = activeFreq;
        gain.gain.value = 0.04;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        oscNodeRef.current = osc;
      }
    } else if (oscNodeRef.current) {
      try { oscNodeRef.current.stop(); } catch { /* noop */ }
      oscNodeRef.current = null;
    }
  }, [soundEnabled, snapshot, project.components]);

  const commitProject = useCallback(
    (updater: (draft: CircuitProject) => void) => {
      setProject((prev) => {
        setHistoryPast((h) => [...h.slice(-30), cloneProject(prev)]);
        setHistoryFuture([]);
        const next = cloneProject(prev);
        updater(next);
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setProject((cur) => {
        setHistoryFuture((f) => [cloneProject(cur), ...f]);
        return previous;
      });
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setProject((cur) => {
        setHistoryPast((p) => [...p, cloneProject(cur)]);
        return next;
      });
      return future.slice(1);
    });
  }, []);

  const handleStart = () => workerRef.current?.postMessage({ type: "START" });
  const handlePause = () => workerRef.current?.postMessage({ type: "PAUSE" });
  const handleStop = () => {
    workerRef.current?.postMessage({ type: "STOP" });
    setSerialLines([]);
  };
  const handleStepOnce = () => workerRef.current?.postMessage({ type: "STEP_ONCE" });

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (snapshot?.running) handleStop();
        else handleStart();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === "r" && selectedId) {
        handleRotateComponent(selectedId);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        handleDeleteComponent(selectedId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, snapshot?.running, handleUndo, handleRedo]);

  const handleLoadPreset = (preset: CircuitProject) => {
    handleStop();
    const copy = cloneProject(preset);
    setProject(copy);
    setHistoryPast([]);
    setHistoryFuture([]);
    setBodePoints([]);
    setSerialLines([]);
    const firstNonBb = Object.values(copy.components).find(
      (c) => COMPONENT_MANIFESTS[c.typeId]?.simulationKind !== "breadboard"
    );
    setSelectedId(firstNonBb?.id ?? null);
    // Auto-open Arduino tab for Arduino preset, Oscilloscope for analog presets
    const hasArduino = Object.values(copy.components).some(
      (c) => COMPONENT_MANIFESTS[c.typeId]?.simulationKind === "arduino_uno"
    );
    if (!isMobile) {
      setDrawerOpen(true);
    } else {
      setShowSchematic(false);
      setMobileSheet("none");
    }
    setDrawerTab(hasArduino ? "arduino" : "scope");
    setPresetsOpen(false);
  };

  const handleNewEmptyBoard = () => {
    handleStop();
    setProject({
      schemaVersion: "2.0.0",
      id: `custom-${Date.now()}`,
      meta: {
        title: { en: "New Circuit", ar: "دائرة جديدة" },
        description: {
          en: "Blank BB-400 breadboard workspace. Drag components from the library to begin.",
          ar: "لوحة تجارب فارغة BB-400. اسحب المكونات من المكتبة للبدء.",
        },
        tags: ["custom"],
      },
      simulationConfig: {
        timeScale: 1,
        precision: "normal",
        ambientTempC: 25,
        enableThermalBurn: true,
      },
      components: {
        bb1: {
          id: "bb1",
          designator: "BB1",
          typeId: "basic.breadboard",
          params: {},
          views: { breadboard: { x: 8, y: 4, rotation: 0 } },
        },
      },
      wires: {},
      firmwareFiles: {},
      scopeProbes: {},
    });
    setSelectedId(null);
  };

  const handleMoveComponent = (compId: string, x: number, y: number) => {
    setProject((prev) => {
      const comp = prev.components[compId];
      if (!comp || (comp.views.breadboard.x === x && comp.views.breadboard.y === y)) return prev;
      return {
        ...prev,
        components: {
          ...prev.components,
          [compId]: {
            ...comp,
            views: {
              ...comp.views,
              breadboard: { ...comp.views.breadboard, x, y },
            },
          },
        },
      };
    });
  };

  const handleAddWire = (
    from: EndpointRef,
    to: EndpointRef,
    color: string,
    routing: "orthogonal_90" | "curved",
    cornerFlipped: boolean
  ) => {
    // Auto-color VCC/GND connections
    let autoColor = color;
    if (
      (from.kind === "component_pin" && (from.pinId === "gnd" || from.pinId === "neg")) ||
      (to.kind === "component_pin" && (to.pinId === "gnd" || to.pinId === "neg")) ||
      (from.kind === "breadboard_hole" && (from.holeId.startsWith("tn") || from.holeId.startsWith("bn")))
    ) {
      autoColor = "#1e293b";
    } else if (
      (from.kind === "component_pin" && (from.pinId === "pos" || from.pinId === "v5")) ||
      (from.kind === "breadboard_hole" && (from.holeId.startsWith("tp") || from.holeId.startsWith("bp")))
    ) {
      autoColor = "#ef4444";
    }

    commitProject((draft) => {
      const id = `w_${Date.now().toString(36)}`;
      draft.wires[id] = {
        id,
        view: "breadboard",
        from,
        to,
        waypoints: [],
        routingStyle: routing,
        cornerFlipped,
        color: autoColor,
      };
    });
  };

  const handleDropNewComponent = (
    typeId: string,
    subtypeId: string | undefined,
    gridX: number,
    gridY: number
  ) => {
    const m = COMPONENT_MANIFESTS[typeId];
    if (!m) return;
    const id = `cmp_${Date.now().toString(36)}`;
    const existingCount = Object.values(project.components).filter(
      (c) => COMPONENT_MANIFESTS[c.typeId]?.designatorPrefix === m.designatorPrefix
    ).length;
    const subtype = m.subtypes?.find((s) => s.id === (subtypeId ?? m.defaultSubtypeId));
    const params = { ...m.defaultParams, ...(subtype?.paramsOverride ?? {}) };

    commitProject((draft) => {
      draft.components[id] = {
        id,
        designator: `${m.designatorPrefix}${existingCount + 1}`,
        typeId,
        subtypeId: subtype?.id,
        params,
        views: {
          breadboard: { x: gridX, y: gridY, rotation: 0 },
          schematic: { x: 140 + (existingCount % 4) * 120, y: 120, rotation: 0, autoPlaced: true },
        },
      };
      if (m.simulationKind === "arduino_uno") {
        draft.firmwareFiles[id] = {
          componentId: id,
          board: "arduino:avr:uno",
          sourceCode: `void setup() {\n  pinMode(13, OUTPUT);\n  Serial.begin(9600);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n`,
        };
      }
    });
    setSelectedId(id);
  };

  const handleUpdateParam = (compId: string, key: string, value: number | string | boolean) => {
    setProject((prev) => {
      const comp = prev.components[compId];
      if (!comp) return prev;
      return {
        ...prev,
        components: {
          ...prev.components,
          [compId]: { ...comp, params: { ...comp.params, [key]: value } },
        },
      };
    });
    workerRef.current?.postMessage({ type: "UPDATE_PARAM", componentId: compId, key, value });
  };

  const handleUpdateSubtype = (compId: string, subtypeId: string) => {
    const comp = project.components[compId];
    const m = comp ? COMPONENT_MANIFESTS[comp.typeId] : null;
    const sub = m?.subtypes?.find((s) => s.id === subtypeId);
    if (!comp || !sub) return;
    commitProject((draft) => {
      const target = draft.components[compId];
      target.subtypeId = subtypeId;
      if (sub.paramsOverride) {
        target.params = { ...target.params, ...sub.paramsOverride };
      }
    });
  };

  const handleRotateComponent = (compId: string) => {
    commitProject((draft) => {
      const comp = draft.components[compId];
      if (!comp || COMPONENT_MANIFESTS[comp.typeId]?.simulationKind === "breadboard") return;
      comp.views.breadboard.rotation = (((comp.views.breadboard.rotation + 90) % 360) as 0 | 90 | 180 | 270);
    });
  };

  const handleDuplicateComponent = (compId: string) => {
    const orig = project.components[compId];
    if (!orig) return;
    const id = `cmp_${Date.now().toString(36)}`;
    commitProject((draft) => {
      const copy = JSON.parse(JSON.stringify(orig)) as ComponentInstance;
      copy.id = id;
      copy.designator = `${orig.designator}_2`;
      copy.views.breadboard.x += 2;
      copy.views.breadboard.y += 2;
      draft.components[id] = copy;
    });
    setSelectedId(id);
  };

  const handleDeleteComponent = (compId: string) => {
    if (COMPONENT_MANIFESTS[project.components[compId]?.typeId ?? ""]?.simulationKind === "breadboard") {
      return;
    }
    commitProject((draft) => {
      delete draft.components[compId];
      for (const [wid, w] of Object.entries(draft.wires)) {
        if (
          (w.from.kind === "component_pin" && w.from.componentId === compId) ||
          (w.to.kind === "component_pin" && w.to.componentId === compId)
        ) {
          delete draft.wires[wid];
        }
      }
    });
    setSelectedId(null);
    setQuickCardOpen(false);
  };

  const handleUpdateWire = (wireId: string, patch: Partial<CircuitProject["wires"][string]>) => {
    commitProject((draft) => {
      const w = draft.wires[wireId];
      if (w) {
        draft.wires[wireId] = { ...w, ...patch };
      }
    });
  };

  const handleDeleteWire = (wireId: string) => {
    commitProject((draft) => {
      delete draft.wires[wireId];
    });
    setSelectedWireId(null);
    setQuickCardOpen(false);
  };

  const handleToggleControl = (compId: string) => {
    const comp = project.components[compId];
    if (!comp) return;
    handleUpdateParam(compId, "closed", !Boolean(comp.params.closed));
  };

  const handleAutoFixBurned = () => {
    // Smart diagnostic fix: bump any low series resistor to 330Ω and reset thermal state
    commitProject((draft) => {
      for (const c of Object.values(draft.components)) {
        if (COMPONENT_MANIFESTS[c.typeId]?.simulationKind === "resistor" && Number(c.params.resistance ?? 0) < 220) {
          c.params.resistance = 330;
        }
      }
    });
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `voltforge-${project.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as CircuitProject;
        if (parsed.schemaVersion && parsed.components) {
          handleLoadPreset(parsed);
        }
      } catch {
        /* ignore invalid file */
      }
    };
    reader.readAsText(file);
  };

  const groupedLibrary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const groups = new Map<ComponentCategory, typeof COMPONENT_MANIFESTS_LIST>();
    for (const m of COMPONENT_MANIFESTS_LIST) {
      if (
        q &&
        !m.labels.en.toLowerCase().includes(q) &&
        !m.labels.ar.toLowerCase().includes(q) &&
        !m.typeId.toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = groups.get(m.category) ?? [];
      list.push(m);
      groups.set(m.category, list);
    }
    return Array.from(groups.entries());
  }, [searchQuery]);

  const arduinoComp = useMemo(
    () =>
      Object.values(project.components).find(
        (c) => COMPONENT_MANIFESTS[c.typeId]?.simulationKind === "arduino_uno"
      ) ?? null,
    [project.components]
  );

  const spiceText = useMemo(
    () => generateSpiceNetlist(project, COMPONENT_MANIFESTS, netlist),
    [project, netlist]
  );

  const bomItems = useMemo(
    () => extractBom(project, COMPONENT_MANIFESTS),
    [project]
  );

  const selectedComp = selectedId ? project.components[selectedId] ?? null : null;
  const selectedWire = selectedWireId ? project.wires[selectedWireId] ?? null : null;

  return (
    <div className="vf-app">
      {/* Top Toolbar */}
      <header className="vf-header">
        <div className="vf-header-group">
          <div className="vf-brand">
            <div className="vf-brand-mark">VF</div>
            <div>
              <h1 className="vf-brand-title">VoltForge Studio</h1>
            </div>
            <span className="vf-engine-badge">
              {wasmReady ? "Rust/WASM • Ready" : "Loading WASM..."}
            </span>
          </div>

          <div className="vf-pill-bar">
            <button className="vf-btn vf-desktop-only" onClick={handleNewEmptyBoard} title={locale === "ar" ? "دائرة جديدة" : "New Empty Board"}>
              <Plus size={14} />
            </button>
            <button className="vf-btn" onClick={() => setPresetsOpen(true)} title={project.meta.title[locale]}>
              <FolderOpen size={14} />
              <span className="vf-preset-title-text">{project.meta.title[locale]}</span>
            </button>
            <button className="vf-btn vf-desktop-only" onClick={handleDownloadJson} title="Export JSON">
              <Download size={14} />
            </button>
            <label className="vf-btn vf-desktop-only" style={{ cursor: "pointer" }} title="Import JSON">
              <input type="file" accept=".json" style={{ display: "none" }} onChange={handleOpenJson} />
              <span style={{ fontSize: 11 }}>{locale === "ar" ? "فتح" : "Open"}</span>
            </label>
          </div>
        </div>

        <div className="vf-header-group vf-desktop-only">
          <div className="vf-pill-bar">
            <button className="vf-btn" onClick={handleUndo} disabled={historyPast.length === 0} title="Undo (Ctrl+Z)">
              <Undo2 size={14} />
            </button>
            <button className="vf-btn" onClick={handleRedo} disabled={historyFuture.length === 0} title="Redo (Ctrl+Y)">
              <Redo2 size={14} />
            </button>
          </div>

          <div className="vf-pill-bar">
            {WIRE_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setWireColor(c)}
                title={`Wire color ${c}`}
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  border: wireColor === c ? "2px solid #ffffff" : "1px solid rgba(255,255,255,0.2)",
                  background: c,
                  cursor: "pointer",
                  margin: "0 1px",
                }}
              />
            ))}
            <button
              className="vf-btn"
              style={{ height: 24, padding: "0 5px", fontSize: 10.5 }}
              onClick={() => setWireRouting((r) => (r === "orthogonal_90" ? "curved" : "orthogonal_90"))}
            >
              {wireRouting === "orthogonal_90" ? "90°" : "Curve"}
            </button>
          </div>

          <div className="vf-pill-bar">
            <button className={`vf-btn ${showSchematic ? "active" : ""}`} onClick={() => setShowSchematic((v) => !v)}>
              <Layers size={14} />
              <span>{locale === "ar" ? "المخطط" : "Schematic"}</span>
            </button>
            <button className={`vf-btn ${showHeatmap ? "active" : ""}`} onClick={() => setShowHeatmap((v) => !v)}>
              <Flame size={14} />
              <span>{locale === "ar" ? "الجهد" : "Voltage"}</span>
            </button>
            <button className={`vf-btn ${showValues ? "active" : ""}`} onClick={() => setShowValues((v) => !v)}>
              <span>{locale === "ar" ? "القيم" : "Values"}</span>
            </button>
            <button className="vf-btn" onClick={() => setSoundEnabled((v) => !v)} title="Web Audio Buzzer">
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
          </div>
        </div>

        <div className="vf-header-group">
          <button className="vf-btn vf-desktop-only" onClick={() => setDarkTheme((d) => !d)} title="Toggle Theme">
            {darkTheme ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            className="vf-btn vf-btn-outline"
            onClick={() => setLocale((l) => (l === "ar" ? "en" : "ar"))}
          >
            {locale === "ar" ? "EN" : "العربية"}
          </button>

          {snapshot?.running ? (
            <div className="vf-header-group">
              <span
                className="vf-desktop-only"
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: 11.5,
                  color: "var(--accent-emerald)",
                  padding: "0 6px",
                }}
              >
                t={(snapshot.simTimeSec * 1000).toFixed(1)}ms
              </span>
              <select
                className="vf-select vf-desktop-only"
                value={project.simulationConfig.timeScale}
                onChange={(e) => {
                  const ts = Number(e.target.value);
                  setProject((p) => ({
                    ...p,
                    simulationConfig: { ...p.simulationConfig, timeScale: ts },
                  }));
                  workerRef.current?.postMessage({ type: "SET_TIME_SCALE", timeScale: ts });
                }}
              >
                <option value={1}>×1</option>
                <option value={0.1}>×0.1</option>
                <option value={0.01}>×0.01</option>
                <option value={0.002}>×0.002</option>
              </select>
              <button className="vf-btn vf-btn-outline vf-desktop-only" onClick={handlePause} title="Pause">
                <Pause size={15} />
              </button>
              <button className="vf-btn vf-btn-danger" id="btn-stop-sim" onClick={handleStop}>
                <Square size={14} />
                <span>{locale === "ar" ? "إيقاف" : "Stop"}</span>
              </button>
            </div>
          ) : (
            <div className="vf-header-group">
              <button className="vf-btn vf-btn-outline vf-desktop-only" onClick={handleStepOnce} title="Single Step">
                <StepForward size={15} />
              </button>
              <button className="vf-btn vf-btn-primary" id="btn-start-sim" onClick={handleStart} disabled={!wasmReady}>
                <Play size={14} />
                <span>{isMobile ? (locale === "ar" ? "تشغيل" : "Run") : (locale === "ar" ? "تشغيل المحاكاة" : "Start Simulation")}</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Docked 3-Column Lab Workspace */}
      <main className="vf-main">
        {/* Left Component Library Sidebar (Desktop) */}
        <aside className={`vf-sidebar ${sidebarOpen ? "" : "collapsed"}`} aria-label="Component Library">
          <div className="vf-sidebar-top">
            <button className="vf-presets-btn" id="btn-open-presets" onClick={() => setPresetsOpen(true)}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                  {locale === "ar" ? "الدوائر الجاهزة والمشاريع" : "Ready Circuits & Labs"}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {locale === "ar"
                    ? `${PRESET_CIRCUITS.length} مختبرات تفاعلية (MNA / Bode / avr8js)`
                    : `${PRESET_CIRCUITS.length} interactive labs (MNA / Bode / avr8js)`}
                </div>
              </div>
              <FolderOpen size={16} color="var(--accent-emerald)" />
            </button>

            <input
              className="vf-search-input"
              placeholder={locale === "ar" ? "ابحث في المكونات..." : "Search components..."}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="vf-library-scroll">
            {groupedLibrary.map(([cat, items]) => (
              <div key={cat}>
                <div className="vf-cat-title">{CATEGORY_LABELS[cat][locale]}</div>
                <div className="vf-comp-grid">
                  {items.map((m) => {
                    const selectedSub = cardSubtypes[m.typeId] ?? m.defaultSubtypeId ?? "";
                    return (
                      <div
                        key={m.typeId}
                        className="vf-comp-card"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData("application/voltforge-type", m.typeId);
                          if (selectedSub) {
                            e.dataTransfer.setData("application/voltforge-subtype", selectedSub);
                          }
                        }}
                        onDoubleClick={() => handleDropNewComponent(m.typeId, selectedSub || undefined, 16, 10)}
                        title={m.description[locale]}
                      >
                        <div className="vf-comp-thumb-wrap">
                          <ComponentThumbnail typeId={m.typeId} subtypeId={selectedSub || m.defaultSubtypeId} size={46} />
                        </div>
                        <div className="vf-comp-card-head">
                          <span className="vf-comp-name">{m.labels[locale]}</span>
                          <span className="vf-comp-prefix">{m.designatorPrefix}</span>
                        </div>
                        {m.subtypes && m.subtypes.length > 0 && (
                          <select
                            className="vf-subtype-select"
                            value={selectedSub}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setCardSubtypes((prev) => ({ ...prev, [m.typeId]: e.target.value }))
                            }
                          >
                            {m.subtypes.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.label[locale]}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Center Workspace + Split Schematic + Bottom Instrument Lab Drawer */}
        <section className="vf-center">
          <div className="vf-canvas-stage">
            {showSchematic && (
              <SchematicPanel
                project={project}
                netlist={netlist}
                snapshot={snapshot}
                selectedId={selectedId}
                onSelect={(id) => {
                  setSelectedWireId(null);
                  setSelectedId(id);
                  setQuickCardOpen(true);
                }}
                locale={locale}
              />
            )}

            {(!isMobile || !showSchematic) && (
              <CanvasWorkspace
                project={project}
                netlist={netlist}
                snapshot={snapshot}
                selectedId={selectedId}
                selectedWireId={selectedWireId}
                interactionMode={interactionMode}
                onChangeMode={setInteractionMode}
                onSelect={(id) => {
                  setSelectedId(id);
                  if (id) {
                    setSelectedWireId(null);
                    setQuickCardOpen(true);
                  } else if (!selectedWireId) {
                    setQuickCardOpen(false);
                  }
                }}
                onSelectWire={(wid) => {
                  setSelectedWireId(wid);
                  if (wid) {
                    setSelectedId(null);
                    setQuickCardOpen(true);
                  } else if (!selectedId) {
                    setQuickCardOpen(false);
                  }
                }}
                onMoveComponent={handleMoveComponent}
                onAddWire={handleAddWire}
                onDropNewComponent={handleDropNewComponent}
                onToggleControl={handleToggleControl}
                showValues={showValues}
                showHeatmap={showHeatmap}
                wireColor={wireColor}
                wireRouting={wireRouting}
                darkTheme={darkTheme}
                locale={locale}
                overlaySlot={
                  quickCardOpen && (selectedComp || selectedWire) ? (
                    <QuickEditCard
                      component={selectedComp}
                      wire={selectedWire}
                      telemetry={selectedComp ? snapshot?.components[selectedComp.id] : undefined}
                      onUpdateParam={handleUpdateParam}
                      onUpdateSubtype={handleUpdateSubtype}
                      onRotate={handleRotateComponent}
                      onDeleteComponent={handleDeleteComponent}
                      onUpdateWire={handleUpdateWire}
                      onDeleteWire={handleDeleteWire}
                      onClose={() => setQuickCardOpen(false)}
                      locale={locale}
                    />
                  ) : null
                }
              />
            )}
          </div>

          {/* Bottom Lab Drawer (Desktop) */}
          <div className="vf-bottom-drawer" style={{ height: drawerOpen ? 256 : 38 }}>
            <div className="vf-drawer-tabs">
              <div className="vf-tab-list">
                <button
                  className={`vf-tab-btn ${drawerTab === "scope" ? "active" : ""}`}
                  onClick={() => { setDrawerTab("scope"); setDrawerOpen(true); }}
                >
                  <Activity size={14} />
                  <span>{locale === "ar" ? "راسم الإشارة و Bode (WASM)" : "Oscilloscope & Bode"}</span>
                </button>
                <button
                  className={`vf-tab-btn ${drawerTab === "arduino" ? "active" : ""}`}
                  onClick={() => { setDrawerTab("arduino"); setDrawerOpen(true); }}
                >
                  <Cpu size={14} />
                  <span>{locale === "ar" ? "محرر Arduino (avr8js + WebSerial)" : "Arduino IDE (avr8js)"}</span>
                </button>
                <button
                  className={`vf-tab-btn ${drawerTab === "spice" ? "active" : ""}`}
                  onClick={() => { setDrawerTab("spice"); setDrawerOpen(true); }}
                >
                  <FileCode2 size={14} />
                  <span>SPICE .cir</span>
                </button>
                <button
                  className={`vf-tab-btn ${drawerTab === "bom" ? "active" : ""}`}
                  onClick={() => { setDrawerTab("bom"); setDrawerOpen(true); }}
                >
                  <span>{locale === "ar" ? `قائمة القطع BOM (${bomItems.length})` : `BOM (${bomItems.length})`}</span>
                </button>
              </div>

              <div style={{ display: "flex", gap: 6 }}>
                <button className="vf-btn" style={{ height: 26, fontSize: 11 }} onClick={() => setSidebarOpen((v) => !v)}>
                  {sidebarOpen
                    ? locale === "ar" ? "إخفاء المكتبة" : "Hide Library"
                    : locale === "ar" ? "إظهار المكتبة" : "Show Library"}
                </button>
                <button className="vf-btn" style={{ height: 26, fontSize: 11 }} onClick={() => setDrawerOpen((v) => !v)}>
                  {drawerOpen ? (locale === "ar" ? "تصغير" : "Collapse") : (locale === "ar" ? "فتح المختبر" : "Expand Lab")}
                </button>
              </div>
            </div>

            {drawerOpen && (
              <div className="vf-drawer-body">
                {drawerTab === "scope" && (
                  <OscilloscopePanel
                    snapshot={snapshot}
                    bodePoints={bodePoints}
                    onRunBode={(fStart, fStop) =>
                      workerRef.current?.postMessage({ type: "COMPUTE_BODE", fStart, fStop, points: 72 })
                    }
                    locale={locale}
                  />
                )}

                {drawerTab === "arduino" && (
                  arduinoComp ? (
                    <ArduinoIdePanel
                      componentId={arduinoComp.id}
                      sourceCode={project.firmwareFiles[arduinoComp.id]?.sourceCode ?? ""}
                      onChangeCode={(code) =>
                        setProject((prev) => ({
                          ...prev,
                          firmwareFiles: {
                            ...prev.firmwareFiles,
                            [arduinoComp.id]: {
                              ...(prev.firmwareFiles[arduinoComp.id] ?? {
                                componentId: arduinoComp.id,
                                board: "arduino:avr:uno",
                              }),
                              sourceCode: code,
                            },
                          },
                        }))
                      }
                      onUploadFirmware={(cid, opts) => {
                        setSerialLines([]);
                        workerRef.current?.postMessage({ type: "LOAD_FIRMWARE", componentId: cid, ...opts });
                        if (!snapshot?.running) handleStart();
                      }}
                      serialLines={serialLines}
                      onClearSerial={() => setSerialLines([])}
                      mcuPins={snapshot?.mcuPins?.[arduinoComp.id]}
                      locale={locale}
                    />
                  ) : (
                    <div style={{ padding: 20, color: "var(--text-secondary)", fontSize: 13, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <span>
                        {locale === "ar"
                          ? "لا توجد لوحة Arduino Uno في الدائرة الحالية."
                          : "No Arduino Uno board in the current circuit."}
                      </span>
                      <button
                        className="vf-btn vf-btn-primary"
                        onClick={() => handleLoadPreset(PRESET_CIRCUITS[4])}
                      >
                        {locale === "ar" ? "تحميل مختبر Arduino (avr8js)" : "Load Arduino avr8js Lab"}
                      </button>
                    </div>
                  )
                )}

                {drawerTab === "spice" && (
                  <pre
                    style={{
                      flex: 1,
                      padding: 12,
                      margin: 0,
                      overflow: "auto",
                      background: "#070c15",
                      color: "#38bdf8",
                      fontFamily: "var(--font-mono)",
                      fontSize: 11.5,
                      direction: "ltr",
                      textAlign: "left",
                    }}
                  >
                    {spiceText}
                  </pre>
                )}

                {drawerTab === "bom" && (
                  <div style={{ flex: 1, overflow: "auto", padding: 12 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--border-strong)", color: "var(--text-muted)", textAlign: "start" }}>
                          <th style={{ padding: "6px 8px", textAlign: "start" }}>{locale === "ar" ? "المكون" : "Component"}</th>
                          <th style={{ padding: "6px 8px", textAlign: "start" }}>{locale === "ar" ? "الرموز" : "Designators"}</th>
                          <th style={{ padding: "6px 8px", textAlign: "start" }}>{locale === "ar" ? "المواصفات" : "Spec"}</th>
                          <th style={{ padding: "6px 8px", textAlign: "start" }}>{locale === "ar" ? "الكمية" : "Qty"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bomItems.map((item) => (
                          <tr key={`${item.typeId}-${item.spec}`} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                            <td style={{ padding: "6px 8px", fontWeight: 600 }}>{item.name[locale]}</td>
                            <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", color: "var(--accent-cyan)" }}>
                              {item.designators.join(", ")}
                            </td>
                            <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)" }}>{item.spec}</td>
                            <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", fontWeight: 700 }}>{item.quantity}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Docked Right Inspector Sidebar (Desktop) */}
        <InspectorPanel
          project={project}
          selectedComponent={selectedComp}
          telemetry={selectedComp ? snapshot?.components[selectedComp.id] : undefined}
          snapshot={snapshot}
          onUpdateParam={handleUpdateParam}
          onUpdateSubtype={handleUpdateSubtype}
          onRotate={handleRotateComponent}
          onDuplicate={handleDuplicateComponent}
          onDelete={handleDeleteComponent}
          onAutoFixBurned={handleAutoFixBurned}
          locale={locale}
        />
      </main>

      {/* Mobile Native Bottom Action Dock (<= 860px) */}
      <nav className="vf-mobile-dock" aria-label="Mobile Navigation">
        <button
          id="mob-dock-library"
          className={`vf-dock-btn ${mobileSheet === "library" ? "active" : ""}`}
          onClick={() => setMobileSheet((s) => (s === "library" ? "none" : "library"))}
        >
          <Plus size={18} />
          <span>{locale === "ar" ? "المكتبة" : "Parts"}</span>
        </button>

        <button
          id="mob-dock-schematic"
          className={`vf-dock-btn ${showSchematic ? "active" : ""}`}
          onClick={() => {
            setMobileSheet("none");
            setShowSchematic((v) => !v);
          }}
        >
          <Layers size={18} />
          <span>{locale === "ar" ? "المخطط" : "Schematic"}</span>
        </button>

        <button
          id="mob-dock-inspector"
          className={`vf-dock-btn ${mobileSheet === "inspector" ? "active" : ""}`}
          onClick={() => setMobileSheet((s) => (s === "inspector" ? "none" : "inspector"))}
        >
          <SlidersHorizontal size={18} />
          <span>{locale === "ar" ? "الخصائص" : "Inspect"}</span>
          {(snapshot?.warnings?.length ?? 0) > 0 ? (
            <span className="vf-dock-badge danger" />
          ) : selectedComp ? (
            <span className="vf-dock-badge" />
          ) : null}
        </button>

        <button
          id="mob-dock-lab"
          className={`vf-dock-btn ${mobileSheet === "lab" ? "active" : ""}`}
          onClick={() => setMobileSheet((s) => (s === "lab" ? "none" : "lab"))}
        >
          <Activity size={18} />
          <span>{locale === "ar" ? "المختبر" : "Lab"}</span>
        </button>

        <button
          id="mob-dock-tools"
          className={`vf-dock-btn ${mobileSheet === "tools" ? "active" : ""}`}
          onClick={() => setMobileSheet((s) => (s === "tools" ? "none" : "tools"))}
        >
          <Wrench size={18} />
          <span>{locale === "ar" ? "أدوات" : "Tools"}</span>
        </button>
      </nav>

      {/* Mobile Bottom Sheet Overlay */}
      {isMobile && mobileSheet !== "none" && (
        <div className="vf-sheet-backdrop" onClick={() => setMobileSheet("none")}>
          <div className="vf-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="vf-sheet-handle" />
            <div className="vf-pane-header">
              <span>
                {mobileSheet === "library"
                  ? locale === "ar" ? "مكتبة المكونات (اضغط للإضافة)" : "Component Library (Tap to Add)"
                  : mobileSheet === "inspector"
                    ? locale === "ar" ? "الخصائص والقياسات الحية" : "Inspector & Live Telemetry"
                    : mobileSheet === "lab"
                      ? locale === "ar" ? "مختبر القياس والأردوينو" : "Lab Instruments & Arduino"
                      : locale === "ar" ? "أدوات التوصيل والإعدادات" : "Wiring & Lab Tools"}
              </span>
              <button className="vf-btn" onClick={() => setMobileSheet("none")}>✕</button>
            </div>

            <div className="vf-sheet-body">
              {mobileSheet === "library" && (
                <>
                  <div className="vf-sidebar-top">
                    <button
                      className="vf-presets-btn"
                      onClick={() => {
                        setMobileSheet("none");
                        setPresetsOpen(true);
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                          {locale === "ar" ? "الدوائر الجاهزة والمشاريع" : "Ready Circuits & Labs"}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {locale === "ar" ? `${PRESET_CIRCUITS.length} مختبرات تفاعلية` : `${PRESET_CIRCUITS.length} interactive labs`}
                        </div>
                      </div>
                      <FolderOpen size={16} color="var(--accent-emerald)" />
                    </button>
                    <input
                      className="vf-search-input"
                      placeholder={locale === "ar" ? "ابحث في المكونات..." : "Search components..."}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <div className="vf-library-scroll">
                    {groupedLibrary.map(([cat, items]) => (
                      <div key={cat}>
                        <div className="vf-cat-title">{CATEGORY_LABELS[cat][locale]}</div>
                        <div className="vf-comp-grid">
                          {items.map((m) => {
                            const selectedSub = cardSubtypes[m.typeId] ?? m.defaultSubtypeId ?? "";
                            return (
                              <div
                                key={m.typeId}
                                className="vf-comp-card"
                                onClick={() => {
                                  handleDropNewComponent(m.typeId, selectedSub || undefined, 16, 10);
                                  setInteractionMode("select");
                                  setQuickCardOpen(true);
                                  setMobileSheet("none");
                                }}
                              >
                                <div className="vf-comp-thumb-wrap">
                                  <ComponentThumbnail typeId={m.typeId} subtypeId={selectedSub || m.defaultSubtypeId} size={46} />
                                </div>
                                <div className="vf-comp-card-head">
                                  <span className="vf-comp-name">{m.labels[locale]}</span>
                                  <span className="vf-comp-prefix">{m.designatorPrefix}</span>
                                </div>
                                {m.subtypes && m.subtypes.length > 0 && (
                                  <select
                                    className="vf-subtype-select"
                                    value={selectedSub}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      setCardSubtypes((prev) => ({ ...prev, [m.typeId]: e.target.value }))
                                    }
                                  >
                                    {m.subtypes.map((st) => (
                                      <option key={st.id} value={st.id}>
                                        {st.label[locale]}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {mobileSheet === "inspector" && (
                <InspectorPanel
                  project={project}
                  selectedComponent={selectedComp}
                  telemetry={selectedComp ? snapshot?.components[selectedComp.id] : undefined}
                  snapshot={snapshot}
                  onUpdateParam={handleUpdateParam}
                  onUpdateSubtype={handleUpdateSubtype}
                  onRotate={handleRotateComponent}
                  onDuplicate={handleDuplicateComponent}
                  onDelete={(id) => {
                    handleDeleteComponent(id);
                    setMobileSheet("none");
                  }}
                  onAutoFixBurned={handleAutoFixBurned}
                  locale={locale}
                />
              )}

              {mobileSheet === "lab" && (
                <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                  <div className="vf-drawer-tabs" style={{ overflowX: "auto" }}>
                    <div className="vf-tab-list">
                      <button className={`vf-tab-btn ${drawerTab === "scope" ? "active" : ""}`} onClick={() => setDrawerTab("scope")}>
                        <Activity size={13} />
                        <span>{locale === "ar" ? "أوسيلوسكوب و Bode" : "Scope & Bode"}</span>
                      </button>
                      <button className={`vf-tab-btn ${drawerTab === "arduino" ? "active" : ""}`} onClick={() => setDrawerTab("arduino")}>
                        <Cpu size={13} />
                        <span>Arduino</span>
                      </button>
                      <button className={`vf-tab-btn ${drawerTab === "spice" ? "active" : ""}`} onClick={() => setDrawerTab("spice")}>
                        <span>SPICE</span>
                      </button>
                      <button className={`vf-tab-btn ${drawerTab === "bom" ? "active" : ""}`} onClick={() => setDrawerTab("bom")}>
                        <span>BOM</span>
                      </button>
                    </div>
                  </div>

                  {drawerTab === "scope" && (
                    <OscilloscopePanel
                      snapshot={snapshot}
                      bodePoints={bodePoints}
                      onRunBode={(fStart, fStop) =>
                        workerRef.current?.postMessage({ type: "COMPUTE_BODE", fStart, fStop, points: 72 })
                      }
                      locale={locale}
                    />
                  )}
                  {drawerTab === "arduino" && (
                    arduinoComp ? (
                      <ArduinoIdePanel
                        componentId={arduinoComp.id}
                        sourceCode={project.firmwareFiles[arduinoComp.id]?.sourceCode ?? ""}
                        onChangeCode={(code) =>
                          setProject((prev) => ({
                            ...prev,
                            firmwareFiles: {
                              ...prev.firmwareFiles,
                              [arduinoComp.id]: {
                                ...(prev.firmwareFiles[arduinoComp.id] ?? {
                                  componentId: arduinoComp.id,
                                  board: "arduino:avr:uno",
                                }),
                                sourceCode: code,
                              },
                            },
                          }))
                        }
                        onUploadFirmware={(cid, opts) => {
                          setSerialLines([]);
                          workerRef.current?.postMessage({ type: "LOAD_FIRMWARE", componentId: cid, ...opts });
                          if (!snapshot?.running) handleStart();
                        }}
                        serialLines={serialLines}
                        onClearSerial={() => setSerialLines([])}
                        mcuPins={snapshot?.mcuPins?.[arduinoComp.id]}
                        locale={locale}
                      />
                    ) : (
                      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                        <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                          {locale === "ar" ? "لا توجد لوحة Arduino Uno في الدائرة الحالية." : "No Arduino Uno in current circuit."}
                        </span>
                        <button
                          className="vf-btn vf-btn-primary"
                          onClick={() => handleLoadPreset(PRESET_CIRCUITS[4])}
                        >
                          {locale === "ar" ? "تحميل مختبر Arduino (avr8js)" : "Load Arduino avr8js Lab"}
                        </button>
                      </div>
                    )
                  )}
                  {drawerTab === "spice" && (
                    <pre style={{ padding: 12, margin: 0, background: "#070c15", color: "#38bdf8", fontFamily: "var(--font-mono)", fontSize: 11, direction: "ltr", textAlign: "left", overflowX: "auto" }}>
                      {spiceText}
                    </pre>
                  )}
                  {drawerTab === "bom" && (
                    <div style={{ padding: 12, overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid var(--border-strong)", color: "var(--text-muted)" }}>
                            <th style={{ padding: "6px", textAlign: "start" }}>{locale === "ar" ? "المكون" : "Part"}</th>
                            <th style={{ padding: "6px", textAlign: "start" }}>{locale === "ar" ? "المواصفات" : "Spec"}</th>
                            <th style={{ padding: "6px", textAlign: "start" }}>{locale === "ar" ? "العدد" : "Qty"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {bomItems.map((item) => (
                            <tr key={`${item.typeId}-${item.spec}`} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                              <td style={{ padding: "6px", fontWeight: 600 }}>{item.name[locale]}</td>
                              <td style={{ padding: "6px", fontFamily: "var(--font-mono)" }}>{item.spec}</td>
                              <td style={{ padding: "6px", fontFamily: "var(--font-mono)", fontWeight: 700 }}>{item.quantity}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {mobileSheet === "tools" && (
                <div className="vf-tools-grid">
                  <div>
                    <div className="vf-cat-title">{locale === "ar" ? "التحرير والملفات" : "Edit & Files"}</div>
                    <div className="vf-tools-row">
                      <button className="vf-btn vf-btn-outline" onClick={handleUndo} disabled={historyPast.length === 0}>
                        <Undo2 size={14} /> {locale === "ar" ? "تراجع" : "Undo"}
                      </button>
                      <button className="vf-btn vf-btn-outline" onClick={handleRedo} disabled={historyFuture.length === 0}>
                        <Redo2 size={14} /> {locale === "ar" ? "إعادة" : "Redo"}
                      </button>
                      <button className="vf-btn vf-btn-outline" onClick={() => { handleNewEmptyBoard(); setMobileSheet("none"); }}>
                        <Plus size={14} /> {locale === "ar" ? "دائرة جديدة" : "New"}
                      </button>
                      <button className="vf-btn vf-btn-outline" onClick={handleDownloadJson}>
                        <Download size={14} /> JSON
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="vf-cat-title">{locale === "ar" ? "لون ونمط السلك" : "Wire Color & Style"}</div>
                    <div className="vf-tools-row">
                      {WIRE_COLORS.map((c) => (
                        <button
                          key={c}
                          onClick={() => setWireColor(c)}
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: "50%",
                            border: wireColor === c ? "2.5px solid #ffffff" : "1px solid rgba(255,255,255,0.2)",
                            background: c,
                            cursor: "pointer",
                          }}
                        />
                      ))}
                      <button
                        className="vf-btn vf-btn-outline"
                        onClick={() => setWireRouting((r) => (r === "orthogonal_90" ? "curved" : "orthogonal_90"))}
                      >
                        {wireRouting === "orthogonal_90" ? "90°" : "Curved"}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="vf-cat-title">{locale === "ar" ? "خيارات العرض والمحاكاة" : "Display & Simulation"}</div>
                    <div className="vf-tools-row">
                      <button className={`vf-btn vf-btn-outline ${showHeatmap ? "active" : ""}`} onClick={() => setShowHeatmap((v) => !v)}>
                        <Flame size={14} /> {locale === "ar" ? "خريطة الجهد" : "Voltage"}
                      </button>
                      <button className={`vf-btn vf-btn-outline ${showValues ? "active" : ""}`} onClick={() => setShowValues((v) => !v)}>
                        {locale === "ar" ? "إظهار القيم" : "Values"}
                      </button>
                      <button className="vf-btn vf-btn-outline" onClick={() => setDarkTheme((d) => !d)}>
                        {darkTheme ? <Sun size={14} /> : <Moon size={14} />}
                        {darkTheme ? (locale === "ar" ? "نهاري" : "Light") : (locale === "ar" ? "ليلي" : "Dark")}
                      </button>
                      <button className="vf-btn vf-btn-outline" onClick={() => setSoundEnabled((v) => !v)}>
                        {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                        {locale === "ar" ? "الصوت" : "Sound"}
                      </button>
                      <select
                        className="vf-select"
                        value={project.simulationConfig.timeScale}
                        onChange={(e) => {
                          const ts = Number(e.target.value);
                          setProject((p) => ({
                            ...p,
                            simulationConfig: { ...p.simulationConfig, timeScale: ts },
                          }));
                          workerRef.current?.postMessage({ type: "SET_TIME_SCALE", timeScale: ts });
                        }}
                      >
                        <option value={1}>×1</option>
                        <option value={0.1}>×0.1</option>
                        <option value={0.01}>×0.01</option>
                        <option value={0.002}>×0.002</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Preset Circuits Modal */}
      {presetsOpen && (
        <div className="vf-modal-backdrop" onClick={() => setPresetsOpen(false)}>
          <div className="vf-modal" onClick={(e) => e.stopPropagation()}>
            <div className="vf-pane-header">
              <span>{locale === "ar" ? "الدوائر الجاهزة والمختبرات التفاعلية" : "Ready Circuits & Physics Labs"}</span>
              <button className="vf-btn" onClick={() => setPresetsOpen(false)}>✕</button>
            </div>
            <div className="vf-modal-body">
              {PRESET_CIRCUITS.map((preset) => (
                <button
                  key={preset.id}
                  className="vf-preset-card"
                  onClick={() => handleLoadPreset(preset)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{preset.meta.title[locale]}</strong>
                    <div style={{ display: "flex", gap: 5 }}>
                      {preset.meta.tags.map((t) => (
                        <span key={t} className="vf-comp-prefix">{t}</span>
                      ))}
                    </div>
                  </div>
                  <p style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                    {preset.meta.description[locale]}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
