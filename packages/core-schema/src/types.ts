export type Locale = "ar" | "en";

export interface LocalizedText {
  en: string;
  ar: string;
}

export type ComponentCategory =
  | "basic"
  | "power"
  | "semiconductors"
  | "controls"
  | "outputs"
  | "ics"
  | "mcu";

export type PinElectricalType = "passive" | "power" | "ground" | "input" | "output" | "bidir";

export interface PinDefinition {
  id: string;
  name: string;
  type: PinElectricalType;
  /** Offset in breadboard grid units (1 unit = 2.54mm pitch, default 20px on canvas) */
  gridOffset: [number, number];
  /** Optional relative offset in schematic grid units */
  schematicOffset?: [number, number];
}

export interface ComponentSubtype {
  id: string;
  label: LocalizedText;
  paramsOverride?: Record<string, number | string | boolean>;
  color?: string;
  maxPowerW?: number;
  maxCurrentA?: number;
}

export interface ThermalRating {
  thermalResistanceCPerW: number;
  thermalCapacitanceJPerC: number;
  burnTempC: number;
  maxPowerW: number;
  maxCurrentA?: number;
}

export interface ParamDescriptor {
  key: string;
  label: LocalizedText;
  unit?: string;
  kind: "number" | "select" | "boolean";
  min?: number;
  max?: number;
  step?: number;
  quickValues?: Array<{ label: string; value: number }>;
  options?: Array<{ label: LocalizedText; value: string }>;
}

export type SimulationPrimitiveKind =
  | "breadboard"
  | "ground"
  | "resistor"
  | "capacitor"
  | "inductor"
  | "voltage_source"
  | "signal_generator"
  | "diode"
  | "led"
  | "switch"
  | "push_button"
  | "potentiometer"
  | "npn_bjt"
  | "opamp"
  | "buzzer"
  | "arduino_uno";

export interface ComponentManifest {
  typeId: string;
  category: ComponentCategory;
  designatorPrefix: string;
  labels: LocalizedText;
  description: LocalizedText;
  widthUnits: number;
  heightUnits: number;
  defaultParams: Record<string, number | string | boolean>;
  paramDescriptors: ParamDescriptor[];
  subtypes?: ComponentSubtype[];
  defaultSubtypeId?: string;
  pins: PinDefinition[];
  simulationKind: SimulationPrimitiveKind;
  thermal?: ThermalRating;
  schematicSymbol: string;
  pcbFootprint?: string;
}

export interface ComponentInstance {
  id: string;
  designator: string;
  typeId: string;
  subtypeId?: string;
  params: Record<string, number | string | boolean>;
  views: {
    breadboard: {
      /** Grid X in pitch units (1 unit = 20px) */
      x: number;
      /** Grid Y in pitch units (1 unit = 20px) */
      y: number;
      rotation: 0 | 90 | 180 | 270;
      mountedOn?: {
        boardId: string;
        pinToHole: Record<string, string>;
      };
    };
    schematic?: {
      x: number;
      y: number;
      rotation: 0 | 90 | 180 | 270;
      autoPlaced: boolean;
    };
  };
}

export type EndpointRef =
  | { kind: "component_pin"; componentId: string; pinId: string }
  | { kind: "breadboard_hole"; boardId: string; holeId: string };

export interface WireInstance {
  id: string;
  view: "breadboard" | "schematic";
  from: EndpointRef;
  to: EndpointRef;
  waypoints: Array<{ x: number; y: number }>;
  routingStyle: "orthogonal_90" | "curved";
  cornerFlipped?: boolean;
  color: string;
  netLabel?: string;
}

export interface FirmwareProject {
  componentId: string;
  board: "arduino:avr:uno";
  sourceCode: string;
  /** Optional precompiled Intel HEX string for instant execution */
  compiledHex?: string;
  presetFirmwareId?: "blink_serial" | "pwm_fade" | "button_led";
}

export interface CircuitProject {
  schemaVersion: "2.0.0";
  id: string;
  meta: {
    title: LocalizedText;
    description: LocalizedText;
    tags: string[];
  };
  simulationConfig: {
    timeScale: number;
    precision: "fast" | "normal" | "high";
    ambientTempC: number;
    enableThermalBurn: boolean;
  };
  components: Record<string, ComponentInstance>;
  wires: Record<string, WireInstance>;
  firmwareFiles: Record<string, FirmwareProject>;
  scopeProbes: {
    ch1?: EndpointRef;
    ch2?: EndpointRef;
  };
}

/** Extracted electrical netlist sent to the Rust/WASM MNA solver */
export interface ExtractedNet {
  nodeId: number; // 0 is GND
  label: string;
  pinKeys: string[]; // "componentId:pinId"
  holeKeys: string[]; // "boardId:holeId"
  wireIds: string[];
}

export interface ExtractedNetlist {
  nodeCount: number; // count of non-ground nodes (1..nodeCount)
  nets: ExtractedNet[];
  pinToNode: Record<string, number>;
  holeToNode: Record<string, number>;
  wireToNode: Record<string, number>;
  /** Component order used to index telemetry arrays */
  componentIds: string[];
}

export interface ComponentTelemetry {
  voltageDrop: number;
  currentA: number;
  powerW: number;
  tempC: number;
  burned: boolean;
  /** Extra state: e.g. LED brightness 0..1.4, buzzer frequency Hz */
  level: number;
}

export interface SimulationSnapshot {
  simTimeSec: number;
  running: boolean;
  nodeVoltages: Record<number, number>;
  wireCurrents: Record<string, number>;
  components: Record<string, ComponentTelemetry>;
  scopeCh1: number[];
  scopeCh2: number[];
  scopeSampleRateHz: number;
  serialOutput?: string[];
  mcuPins?: Record<string, Record<string, number>>; // componentId -> pinId -> logic voltage
  warnings: string[];
}

export interface BodePoint {
  freqHz: number;
  magnitudeDb: number;
  phaseDeg: number;
}

export interface BomItem {
  typeId: string;
  designators: string[];
  name: LocalizedText;
  spec: string;
  quantity: number;
}
