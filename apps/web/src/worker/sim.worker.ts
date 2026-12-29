import { COMPONENT_MANIFESTS } from "@circuit-sim/component-registry";
import {
  extractNetlist,
  type BodePoint,
  type CircuitProject,
  type ComponentTelemetry,
  type EndpointRef,
  type ExtractedNetlist,
  type SimulationSnapshot,
} from "@circuit-sim/core-schema";
import { ArduinoUnoEmulator } from "@circuit-sim/mcu-runtime";

// C-ABI interface exported by packages/solver-wasm/src/lib.rs
interface SolverWasmExports {
  memory: WebAssembly.Memory;
  solver_new: (nodeCount: number, ambientTempC: number, enableThermalBurn: number) => number;
  solver_free: (ptr: number) => void;
  solver_add_element: (
    ptr: number,
    kind: number,
    n1: number,
    n2: number,
    n3: number,
    p1: number,
    p2: number,
    p3: number,
    p4: number,
    rTh: number,
    cTh: number,
    burnTempC: number
  ) => number;
  solver_update_element: (ptr: number, idx: number, p1: number, p2: number, p3: number, p4: number) => void;
  solver_step: (ptr: number, dt: number) => number;
  solver_reset_thermal: (ptr: number) => void;
  solver_get_sim_time: (ptr: number) => number;
  solver_node_voltages_ptr: (ptr: number) => number;
  solver_elem_telemetry_ptr: (ptr: number) => number;
  solver_solve_bode: (
    ptr: number,
    inNode: number,
    outNode: number,
    fStart: number,
    fStop: number,
    points: number
  ) => number;
  solver_bode_ptr: (ptr: number) => number;
}

const KIND_RESISTOR = 0;
const KIND_CAPACITOR = 1;
const KIND_INDUCTOR = 2;
const KIND_VOLTAGE_SOURCE = 3;
const KIND_SIGNAL_GEN = 4;
const KIND_DIODE = 5;
const KIND_LED = 6;
const KIND_NPN_BJT = 7;
const KIND_OPAMP = 8;
const KIND_GPIO_DRIVER = 9;

type WorkerCommand =
  | { type: "INIT"; wasmUrl: string }
  | { type: "LOAD_PROJECT"; project: CircuitProject }
  | { type: "START" }
  | { type: "PAUSE" }
  | { type: "STOP" }
  | { type: "STEP_ONCE" }
  | { type: "SET_TIME_SCALE"; timeScale: number }
  | { type: "UPDATE_PARAM"; componentId: string; key: string; value: number | string | boolean }
  | { type: "LOAD_FIRMWARE"; componentId: string; sourceCode?: string; compiledHex?: string }
  | { type: "COMPUTE_BODE"; fStart: number; fStop: number; points: number };

let wasm: SolverWasmExports | null = null;
let solverPtr = 0;
let currentProject: CircuitProject | null = null;
let currentNetlist: ExtractedNetlist | null = null;
let running = false;
let timerId: ReturnType<typeof setInterval> | null = null;

// Mapping component IDs -> solver element indices
let compToElemIndices = new Map<string, number[]>();
// Mapping Arduino component ID -> { emulator, pinDrivers: pinId -> elemIdx }
let mcuInstances = new Map<
  string,
  { emu: ArduinoUnoEmulator; pinDrivers: Record<string, number> }
>();

const SCOPE_LEN = 240;
let scopeCh1 = new Array<number>(SCOPE_LEN).fill(0);
let scopeCh2 = new Array<number>(SCOPE_LEN).fill(0);
let scopeSampleRateHz = 2400;

function resolveEndpointNode(ep?: EndpointRef): number {
  if (!ep || !currentNetlist) return 0;
  if (ep.kind === "component_pin") {
    return currentNetlist.pinToNode[`${ep.componentId}:${ep.pinId}`] ?? 0;
  }
  return currentNetlist.holeToNode[`${ep.boardId}:${ep.holeId}`] ?? 0;
}

function waveformToCode(w: unknown): number {
  if (w === "square") return 1;
  if (w === "triangle") return 2;
  if (w === "sawtooth") return 3;
  return 0;
}

function rebuildSolver(): void {
  if (!wasm || !currentProject) return;
  if (solverPtr !== 0) {
    wasm.solver_free(solverPtr);
    solverPtr = 0;
  }
  compToElemIndices.clear();
  mcuInstances.clear();
  scopeCh1.fill(0);
  scopeCh2.fill(0);

  const netlist = extractNetlist(currentProject, COMPONENT_MANIFESTS);
  currentNetlist = netlist;

  solverPtr = wasm.solver_new(
    netlist.nodeCount,
    currentProject.simulationConfig.ambientTempC ?? 25,
    currentProject.simulationConfig.enableThermalBurn ? 1 : 0
  );

  const getNode = (compId: string, pinId: string): number =>
    netlist.pinToNode[`${compId}:${pinId}`] ?? 0;

  for (const compId of netlist.componentIds) {
    const comp = currentProject.components[compId];
    const m = COMPONENT_MANIFESTS[comp.typeId];
    if (!comp || !m) continue;

    const rTh = m.thermal?.thermalResistanceCPerW ?? 180;
    const cTh = m.thermal?.thermalCapacitanceJPerC ?? 0.08;
    const burnC = m.thermal?.burnTempC ?? 165;
    const indices: number[] = [];

    switch (m.simulationKind) {
      case "resistor": {
        const r = Number(comp.params.resistance ?? 330);
        const maxP = Number(comp.params.maxPowerW ?? 0.25);
        // Scale thermal resistance inversely with wattage rating
        const scaledRth = rTh * (0.25 / Math.max(0.1, maxP));
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_RESISTOR,
            getNode(compId, "p1"),
            getNode(compId, "p2"),
            0,
            r,
            0,
            0,
            0,
            scaledRth,
            cTh,
            burnC
          )
        );
        break;
      }
      case "capacitor": {
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_CAPACITOR,
            getNode(compId, "p1"),
            getNode(compId, "p2"),
            0,
            Number(comp.params.capacitance ?? 1e-7),
            0,
            0,
            0,
            rTh,
            cTh,
            burnC
          )
        );
        break;
      }
      case "inductor": {
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_INDUCTOR,
            getNode(compId, "p1"),
            getNode(compId, "p2"),
            0,
            Number(comp.params.inductance ?? 1e-3),
            0,
            0,
            0,
            rTh,
            cTh,
            burnC
          )
        );
        break;
      }
      case "voltage_source": {
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_VOLTAGE_SOURCE,
            getNode(compId, "pos"),
            getNode(compId, "neg"),
            0,
            Number(comp.params.voltage ?? 5),
            0,
            0,
            0,
            rTh,
            cTh,
            burnC
          )
        );
        break;
      }
      case "signal_generator": {
        const amp = Number(comp.params.vpp ?? 5) / 2;
        const freq = Number(comp.params.frequency ?? 1000);
        const offset = Number(comp.params.offset ?? 0);
        const wf = waveformToCode(comp.params.waveform);
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_SIGNAL_GEN,
            getNode(compId, "pos"),
            getNode(compId, "neg"),
            0,
            amp,
            freq,
            offset,
            wf,
            rTh,
            cTh,
            burnC
          )
        );
        break;
      }
      case "switch":
      case "push_button": {
        const r = comp.params.closed ? 0.05 : 1e8;
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_RESISTOR,
            getNode(compId, "p1"),
            getNode(compId, "p2"),
            0,
            r,
            0,
            0,
            0,
            50,
            1.0,
            500
          )
        );
        break;
      }
      case "potentiometer": {
        const total = Number(comp.params.resistance ?? 10000);
        const w = Math.max(0.01, Math.min(0.99, Number(comp.params.wiper ?? 0.5)));
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_RESISTOR,
            getNode(compId, "p1"),
            getNode(compId, "wiper"),
            0,
            total * w,
            0,
            0,
            0,
            150,
            0.2,
            175
          )
        );
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_RESISTOR,
            getNode(compId, "wiper"),
            getNode(compId, "p2"),
            0,
            total * (1 - w),
            0,
            0,
            0,
            150,
            0.2,
            175
          )
        );
        break;
      }
      case "diode": {
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_DIODE,
            getNode(compId, "anode"),
            getNode(compId, "cathode"),
            0,
            Number(comp.params.is ?? 2.52e-9),
            Number(comp.params.n ?? 1.75),
            Number(comp.params.rs ?? 0.6),
            0,
            rTh,
            cTh,
            burnC
          )
        );
        break;
      }
      case "led": {
        const vf = Number(comp.params.vf ?? 1.9);
        // Calibrate Shockley Is so that V_f occurs at ~15mA with n=1.9
        const vte = 1.9 * 0.02585;
        const isCal = 0.015 / Math.exp(Math.min(55, (vf - 0.1) / vte));
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_LED,
            getNode(compId, "anode"),
            getNode(compId, "cathode"),
            0,
            isCal,
            1.9,
            6.0,
            vf,
            rTh,
            cTh,
            burnC
          )
        );
        break;
      }
      case "npn_bjt": {
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_NPN_BJT,
            getNode(compId, "c"),
            getNode(compId, "b"),
            getNode(compId, "e"),
            Number(comp.params.is ?? 1e-14),
            Number(comp.params.beta ?? 200),
            0,
            0,
            rTh,
            cTh,
            burnC
          )
        );
        break;
      }
      case "opamp": {
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_OPAMP,
            getNode(compId, "inp"),
            getNode(compId, "inn"),
            getNode(compId, "out"),
            Number(comp.params.gain ?? 100000),
            Number(comp.params.vSatPos ?? 9),
            Number(comp.params.vSatNeg ?? -9),
            0,
            100,
            0.5,
            300
          )
        );
        break;
      }
      case "buzzer": {
        indices.push(
          wasm.solver_add_element(
            solverPtr,
            KIND_RESISTOR,
            getNode(compId, "pos"),
            getNode(compId, "neg"),
            0,
            Number(comp.params.resistance ?? 45),
            0,
            0,
            0,
            120,
            0.4,
            250
          )
        );
        break;
      }
      case "arduino_uno": {
        // 5V Regulated rail pin
        const v5Node = getNode(compId, "v5");
        const gndNode = getNode(compId, "gnd");
        if (v5Node !== gndNode) {
          indices.push(
            wasm.solver_add_element(
              solverPtr,
              KIND_VOLTAGE_SOURCE,
              v5Node,
              gndNode,
              0,
              5.0,
              0,
              0,
              0,
              50,
              1,
              300
            )
          );
        }
        // Attach realistic 25Ω GPIO PinDrivers for D8..D13
        const fw = currentProject.firmwareFiles[compId];
        const emu = new ArduinoUnoEmulator({
          sourceCode: fw?.sourceCode ?? "void setup(){pinMode(13,OUTPUT);} void loop(){digitalWrite(13,HIGH);delay(500);digitalWrite(13,LOW);delay(500);}",
          compiledHex: fw?.compiledHex,
        });
        const pinDrivers: Record<string, number> = {};
        for (const pinId of ["d8", "d9", "d10", "d11", "d12", "d13"]) {
          const pNode = getNode(compId, pinId);
          const st = emu.pinStates[pinId];
          const eIdx = wasm.solver_add_element(
            solverPtr,
            KIND_GPIO_DRIVER,
            pNode,
            gndNode,
            0,
            st?.voltage ?? 0,
            25.0, // ATmega328P realistic GPIO output resistance ~25Ω
            st?.isOutput ? 1 : 0,
            0,
            100,
            0.5,
            300
          );
          pinDrivers[pinId] = eIdx;
          indices.push(eIdx);
        }
        mcuInstances.set(compId, { emu, pinDrivers });
        break;
      }
      default:
        break;
    }

    compToElemIndices.set(compId, indices);
  }
}

function tickSimulation(singleStep = false): void {
  if (!wasm || solverPtr === 0 || !currentProject || !currentNetlist) return;

  const frameWallDt = 1 / 30; // 30 snapshots/sec to UI (smooth & low overhead)
  const timeScale = currentProject.simulationConfig.timeScale || 1;
  const totalSimDt = singleStep ? 0.001 * timeScale : frameWallDt * timeScale;

  const hasSignalGen = Object.values(currentProject.components).some(
    (c) => COMPONENT_MANIFESTS[c.typeId]?.simulationKind === "signal_generator"
  );
  const subSteps = singleStep ? 1 : hasSignalGen ? 48 : 12;
  const subDt = totalSimDt / subSteps;
  scopeSampleRateHz = 1 / subDt;

  const ch1Node = resolveEndpointNode(currentProject.scopeProbes.ch1);
  const ch2Node = resolveEndpointNode(currentProject.scopeProbes.ch2);

  const serialLines: string[] = [];

  for (let s = 0; s < subSteps; s++) {
    // 1. Advance hardware avr8js MCUs in lockstep
    if (mcuInstances.size > 0) {
      // Scale cycles so interactive blinking stays crisp inside browser Worker (~2.4M cycles/s equivalent)
      const cyclesPerSubstep = Math.max(200, Math.round(2_400_000 * subDt));
      for (const { emu, pinDrivers } of mcuInstances.values()) {
        emu.stepCycles(cyclesPerSubstep);
        for (const [pinId, elemIdx] of Object.entries(pinDrivers)) {
          const st = emu.pinStates[pinId];
          wasm.solver_update_element(
            solverPtr,
            elemIdx,
            st?.voltage ?? 0,
            25.0,
            st?.isOutput ? 1 : 0,
            0
          );
        }
        const newLines = emu.drainSerialLines();
        if (newLines.length > 0) serialLines.push(...newLines);
      }
    }

    // 2. Step Rust/WASM MNA solver
    wasm.solver_step(solverPtr, subDt);

    // 3. Push oscilloscope samples from zero-copy WASM linear memory
    const vPtr = wasm.solver_node_voltages_ptr(solverPtr);
    const vView = new Float64Array(wasm.memory.buffer, vPtr, currentNetlist.nodeCount + 1);
    scopeCh1.push(vView[ch1Node] ?? 0);
    scopeCh2.push(vView[ch2Node] ?? 0);
    if (scopeCh1.length > SCOPE_LEN) scopeCh1.shift();
    if (scopeCh2.length > SCOPE_LEN) scopeCh2.shift();
  }

  publishSnapshot(serialLines);
}

function publishSnapshot(serialOutput?: string[]): void {
  if (!wasm || solverPtr === 0 || !currentProject || !currentNetlist) return;

  const vPtr = wasm.solver_node_voltages_ptr(solverPtr);
  const vView = new Float64Array(wasm.memory.buffer, vPtr, currentNetlist.nodeCount + 1);
  const nodeVoltages: Record<number, number> = {};
  for (let i = 0; i <= currentNetlist.nodeCount; i++) {
    nodeVoltages[i] = vView[i];
  }

  // Count total elements to view telemetry array
  let maxIdx = -1;
  for (const list of compToElemIndices.values()) {
    for (const idx of list) if (idx > maxIdx) maxIdx = idx;
  }
  const elemCount = maxIdx + 1;
  const tPtr = wasm.solver_elem_telemetry_ptr(solverPtr);
  const tView = elemCount > 0 ? new Float64Array(wasm.memory.buffer, tPtr, elemCount * 5) : new Float64Array(0);

  const components: Record<string, ComponentTelemetry> = {};
  const warnings: string[] = [];

  for (const [compId, indices] of compToElemIndices.entries()) {
    if (indices.length === 0) continue;
    const base = indices[0] * 5;
    const vDrop = tView[base] ?? 0;
    const currentA = tView[base + 1] ?? 0;
    const powerW = tView[base + 2] ?? 0;
    const tempC = tView[base + 3] ?? 25;
    const burned = (tView[base + 4] ?? 0) > 0.5;

    const comp = currentProject.components[compId];
    const m = comp ? COMPONENT_MANIFESTS[comp.typeId] : undefined;

    if (burned && comp) {
      warnings.push(`${comp.designator}: Component burned (${tempC.toFixed(0)}°C)! Increase series resistance or lower supply voltage.`);
    } else if (tempC > 85 && comp) {
      warnings.push(`${comp.designator}: Overheating (${tempC.toFixed(0)}°C, ${(powerW * 1000).toFixed(0)}mW).`);
    }

    components[compId] = {
      voltageDrop: vDrop,
      currentA,
      powerW,
      tempC,
      burned,
      level: m?.simulationKind === "buzzer" ? Number(comp.params.toneHz ?? 2048) : Math.abs(currentA),
    };
  }

  // Compute approximate wire currents for animation from endpoint node potential & attached component currents
  const wireCurrents: Record<string, number> = {};
  for (const wire of Object.values(currentProject.wires)) {
    const node = currentNetlist.wireToNode[wire.id] ?? 0;
    const net = currentNetlist.nets.find((n) => n.nodeId === node);
    let maxI = 0;
    if (net) {
      for (const pk of net.pinKeys) {
        const cid = pk.split(":")[0];
        const ci = Math.abs(components[cid]?.currentA ?? 0);
        if (ci > maxI) maxI = ci;
      }
    }
    wireCurrents[wire.id] = maxI;
  }

  const mcuPins: Record<string, Record<string, number>> = {};
  for (const [compId, { emu }] of mcuInstances.entries()) {
    const map: Record<string, number> = {};
    for (const [pid, st] of Object.entries(emu.pinStates)) {
      map[pid] = st.voltage;
    }
    mcuPins[compId] = map;
  }

  const snapshot: SimulationSnapshot = {
    simTimeSec: wasm.solver_get_sim_time(solverPtr),
    running,
    nodeVoltages,
    wireCurrents,
    components,
    scopeCh1: scopeCh1.slice(),
    scopeCh2: scopeCh2.slice(),
    scopeSampleRateHz,
    serialOutput: serialOutput && serialOutput.length > 0 ? serialOutput : undefined,
    mcuPins,
    warnings,
  };

  self.postMessage({ type: "SNAPSHOT", snapshot });
}

function computeBode(fStart: number, fStop: number, points: number): void {
  if (!wasm || solverPtr === 0 || !currentProject || !currentNetlist) return;
  const inNode = resolveEndpointNode(currentProject.scopeProbes.ch1);
  const outNode = resolveEndpointNode(currentProject.scopeProbes.ch2);
  const count = wasm.solver_solve_bode(solverPtr, inNode, outNode, fStart, fStop, points);
  const ptr = wasm.solver_bode_ptr(solverPtr);
  const buf = new Float64Array(wasm.memory.buffer, ptr, count * 3);
  const result: BodePoint[] = [];
  for (let i = 0; i < count; i++) {
    result.push({
      freqHz: buf[i * 3],
      magnitudeDb: buf[i * 3 + 1],
      phaseDeg: buf[i * 3 + 2],
    });
  }
  self.postMessage({ type: "BODE_RESULT", points: result });
}

self.onmessage = async (ev: MessageEvent<WorkerCommand>) => {
  const msg = ev.data;
  switch (msg.type) {
    case "INIT": {
      const resp = await fetch(msg.wasmUrl);
      const bytes = await resp.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      wasm = instance.exports as unknown as SolverWasmExports;
      self.postMessage({ type: "READY" });
      break;
    }
    case "LOAD_PROJECT": {
      currentProject = msg.project;
      rebuildSolver();
      if (running) {
        tickSimulation(true);
      } else {
        publishSnapshot();
      }
      break;
    }
    case "START": {
      if (!running) {
        running = true;
        if (solverPtr === 0) rebuildSolver();
        timerId = setInterval(() => tickSimulation(false), 33);
        tickSimulation(false);
      }
      break;
    }
    case "PAUSE": {
      running = false;
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      publishSnapshot();
      break;
    }
    case "STOP": {
      running = false;
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      rebuildSolver();
      publishSnapshot();
      break;
    }
    case "STEP_ONCE": {
      running = false;
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      tickSimulation(true);
      break;
    }
    case "SET_TIME_SCALE": {
      if (currentProject) {
        currentProject.simulationConfig.timeScale = msg.timeScale;
      }
      break;
    }
    case "UPDATE_PARAM": {
      if (!currentProject || !wasm || solverPtr === 0) break;
      const comp = currentProject.components[msg.componentId];
      if (!comp) break;
      comp.params[msg.key] = msg.value;
      const m = COMPONENT_MANIFESTS[comp.typeId];
      const indices = compToElemIndices.get(msg.componentId) ?? [];
      if (m && indices.length > 0) {
        if (m.simulationKind === "resistor") {
          wasm.solver_update_element(solverPtr, indices[0], Number(comp.params.resistance ?? 330), 0, 0, 0);
        } else if (m.simulationKind === "capacitor") {
          wasm.solver_update_element(solverPtr, indices[0], Number(comp.params.capacitance ?? 1e-7), 0, 0, 0);
        } else if (m.simulationKind === "inductor") {
          wasm.solver_update_element(solverPtr, indices[0], Number(comp.params.inductance ?? 1e-3), 0, 0, 0);
        } else if (m.simulationKind === "voltage_source") {
          wasm.solver_update_element(solverPtr, indices[0], Number(comp.params.voltage ?? 5), 0, 0, 0);
        } else if (m.simulationKind === "signal_generator") {
          wasm.solver_update_element(
            solverPtr,
            indices[0],
            Number(comp.params.vpp ?? 5) / 2,
            Number(comp.params.frequency ?? 1000),
            Number(comp.params.offset ?? 0),
            waveformToCode(comp.params.waveform)
          );
        } else if (m.simulationKind === "switch" || m.simulationKind === "push_button") {
          wasm.solver_update_element(solverPtr, indices[0], comp.params.closed ? 0.05 : 1e8, 0, 0, 0);
        } else if (m.simulationKind === "potentiometer" && indices.length >= 2) {
          const total = Number(comp.params.resistance ?? 10000);
          const w = Math.max(0.01, Math.min(0.99, Number(comp.params.wiper ?? 0.5)));
          wasm.solver_update_element(solverPtr, indices[0], total * w, 0, 0, 0);
          wasm.solver_update_element(solverPtr, indices[1], total * (1 - w), 0, 0, 0);
        } else if (m.simulationKind === "opamp") {
          wasm.solver_update_element(
            solverPtr,
            indices[0],
            Number(comp.params.gain ?? 100000),
            Number(comp.params.vSatPos ?? 9),
            Number(comp.params.vSatNeg ?? -9),
            0
          );
        }
        // If user fixed a value on a burned circuit, reset thermal state cleanly
        if (msg.key === "resistance" || msg.key === "voltage") {
          wasm.solver_reset_thermal(solverPtr);
        }
      }
      if (!running) tickSimulation(true);
      break;
    }
    case "LOAD_FIRMWARE": {
      const mcu = mcuInstances.get(msg.componentId);
      if (mcu) {
        if (msg.compiledHex) mcu.emu.loadHex(msg.compiledHex);
        else if (msg.sourceCode) mcu.emu.loadSourceOffline(msg.sourceCode);
        self.postMessage({ type: "FIRMWARE_LOADED", hex: mcu.emu.lastHex });
      }
      break;
    }
    case "COMPUTE_BODE": {
      computeBode(msg.fStart, msg.fStop, msg.points);
      break;
    }
  }
};
