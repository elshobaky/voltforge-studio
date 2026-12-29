import type { CircuitProject } from "./types";

const BLINK_SERIAL_INO = `// Arduino Uno (ATmega328P @ 16MHz) — Real avr8js Hardware Emulation
// Controls Pin 13 LED and transmits live telemetry over Hardware UART (9600 baud)

int counter = 0;

void setup() {
  pinMode(13, OUTPUT);
  Serial.begin(9600);
  Serial.println("VoltForge AVR Emulator Ready!");
}

void loop() {
  digitalWrite(13, HIGH);
  Serial.print("LED ON  | cycle=");
  Serial.println(counter++);
  delay(500);

  digitalWrite(13, LOW);
  Serial.println("LED OFF");
  delay(500);
}
`;

export const PRESET_CIRCUITS: CircuitProject[] = [
  {
    schemaVersion: "2.0.0",
    id: "preset-led-thermal",
    meta: {
      title: {
        en: "LED & Resistor Thermal Lab",
        ar: "مختبر الليد والمقاومة والفيزياء الحرارية",
      },
      description: {
        en: "9V supply with tactile switch, resistor, and 5mm Red LED. Lower R1 below 80Ω to observe real thermal buildup and component burnout.",
        ar: "مصدر 9 فولت مع مفتاح ومقاومة وليد أحمر. جرّب تقليل المقاومة R1 لأقل من 80 أوم لمشاهدة ارتفاع الحرارة الفيزيائي واحتراق الليد.",
      },
      tags: ["beginner", "thermal", "led"],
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
      v1: {
        id: "v1",
        designator: "V1",
        typeId: "power.battery_9v",
        params: { voltage: 9 },
        views: {
          breadboard: { x: 2, y: 9, rotation: 0 },
          schematic: { x: 100, y: 180, rotation: 0, autoPlaced: true },
        },
      },
      sw1: {
        id: "sw1",
        designator: "SW1",
        typeId: "controls.switch",
        params: { closed: true },
        views: {
          breadboard: { x: 14, y: 10, rotation: 0 },
          schematic: { x: 240, y: 110, rotation: 0, autoPlaced: true },
        },
      },
      r1: {
        id: "r1",
        designator: "R1",
        typeId: "passive.resistor",
        subtypeId: "carbon_025w",
        params: { resistance: 330, maxPowerW: 0.25 },
        views: {
          breadboard: { x: 19, y: 10, rotation: 0 },
          schematic: { x: 380, y: 110, rotation: 0, autoPlaced: true },
        },
      },
      d1: {
        id: "d1",
        designator: "D1",
        typeId: "outputs.led",
        subtypeId: "red_5mm",
        params: { vf: 1.9, maxCurrentA: 0.025 },
        views: {
          breadboard: { x: 25, y: 10, rotation: 0 },
          schematic: { x: 500, y: 180, rotation: 90, autoPlaced: true },
        },
      },
      gnd1: {
        id: "gnd1",
        designator: "GND",
        typeId: "power.ground",
        params: {},
        views: {
          breadboard: { x: 3, y: 16, rotation: 0 },
          schematic: { x: 100, y: 290, rotation: 0, autoPlaced: true },
        },
      },
    },
    wires: {
      w1: {
        id: "w1",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "v1", pinId: "pos" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "tp1" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#ef4444",
        netLabel: "VCC_9V",
      },
      w2: {
        id: "w2",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "v1", pinId: "neg" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "tn1" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
        netLabel: "GND",
      },
      w_gnd: {
        id: "w_gnd",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "gnd1", pinId: "gnd" },
        to: { kind: "component_pin", componentId: "v1", pinId: "neg" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
      w3: {
        id: "w3",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "tp4" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "a5" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#ef4444",
      },
      w4: {
        id: "w4",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "b7" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "b10" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#f59e0b",
      },
      w5: {
        id: "w5",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "b14" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "b16" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#22c55e",
      },
      w6: {
        id: "w6",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "a17" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "tn14" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
    },
    firmwareFiles: {},
    scopeProbes: {
      ch1: { kind: "component_pin", componentId: "r1", pinId: "p1" },
      ch2: { kind: "component_pin", componentId: "d1", pinId: "anode" },
    },
  },
  {
    schemaVersion: "2.0.0",
    id: "preset-rc-filter-bode",
    meta: {
      title: {
        en: "RC Low-Pass Filter (Oscilloscope + Bode Plot)",
        ar: "مرشح تمرير منخفض RC (أوسيلوسكوب + Bode Plot)",
      },
      description: {
        en: "1kHz Sine wave through R=1kΩ and C=100nF (fc = 1.59 kHz). Open the Oscilloscope and Bode Plot tabs to see real-time phase shift and frequency response computed in Rust/WASM.",
        ar: "موجة جيبية 1kHz تمر عبر مقاومة 1kΩ ومكثف 100nF (تردد القطع 1.59kHz). افتح الأوسيلوسكوب ومخطط Bode لمشاهدة إزاحة الطور والاستجابة الترددية بحساب Rust/WASM.",
      },
      tags: ["analog", "filter", "bode", "oscilloscope"],
    },
    simulationConfig: {
      timeScale: 0.002,
      precision: "high",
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
      sg1: {
        id: "sg1",
        designator: "SG1",
        typeId: "power.signal_generator",
        params: { waveform: "sine", frequency: 1000, vpp: 6, offset: 0 },
        views: {
          breadboard: { x: 1, y: 9, rotation: 0 },
          schematic: { x: 100, y: 180, rotation: 0, autoPlaced: true },
        },
      },
      r1: {
        id: "r1",
        designator: "R1",
        typeId: "passive.resistor",
        subtypeId: "metal_05w",
        params: { resistance: 1000, maxPowerW: 0.5 },
        views: {
          breadboard: { x: 15, y: 10, rotation: 0 },
          schematic: { x: 260, y: 110, rotation: 0, autoPlaced: true },
        },
      },
      c1: {
        id: "c1",
        designator: "C1",
        typeId: "passive.capacitor",
        subtypeId: "ceramic",
        params: { capacitance: 1e-7 }, // 100nF -> fc = 1591.5 Hz
        views: {
          breadboard: { x: 19, y: 11, rotation: 90 },
          schematic: { x: 400, y: 180, rotation: 90, autoPlaced: true },
        },
      },
      gnd1: {
        id: "gnd1",
        designator: "GND",
        typeId: "power.ground",
        params: {},
        views: {
          breadboard: { x: 2, y: 16, rotation: 0 },
          schematic: { x: 100, y: 290, rotation: 0, autoPlaced: true },
        },
      },
    },
    wires: {
      w1: {
        id: "w1",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "sg1", pinId: "pos" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "a6" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#eab308",
        netLabel: "VIN",
      },
      w2: {
        id: "w2",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "sg1", pinId: "neg" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "bn1" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
        netLabel: "GND",
      },
      w3: {
        id: "w3",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "gnd1", pinId: "gnd" },
        to: { kind: "component_pin", componentId: "sg1", pinId: "neg" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
      w4: {
        id: "w4",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "j10" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "bn8" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
    },
    firmwareFiles: {},
    scopeProbes: {
      ch1: { kind: "component_pin", componentId: "r1", pinId: "p1" },
      ch2: { kind: "component_pin", componentId: "r1", pinId: "p2" },
    },
  },
  {
    schemaVersion: "2.0.0",
    id: "preset-opamp-inverting",
    meta: {
      title: {
        en: "LM741 Inverting Amplifier (Gain = -4.7x)",
        ar: "مكبّر عمليات عاكس LM741 (كسب -4.7×)",
      },
      description: {
        en: "Inverting Op-Amp with R_in=1kΩ and R_f=4.7kΩ amplifying a 1Vpp sine signal to inverted 4.7Vpp on CH2.",
        ar: "مضخم عمليات عاكس بمقاومة دخل 1kΩ وتغذية راجعة 4.7kΩ يكبر إشارة 1Vpp إلى 4.7Vpp معكوسة الطور على القناة الثانية.",
      },
      tags: ["opamp", "analog", "amplifier"],
    },
    simulationConfig: {
      timeScale: 0.005,
      precision: "high",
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
      sg1: {
        id: "sg1",
        designator: "SG1",
        typeId: "power.signal_generator",
        params: { waveform: "sine", frequency: 200, vpp: 1.0, offset: 0 },
        views: {
          breadboard: { x: 1, y: 9, rotation: 0 },
          schematic: { x: 80, y: 180, rotation: 0, autoPlaced: true },
        },
      },
      r_in: {
        id: "r_in",
        designator: "R1",
        typeId: "passive.resistor",
        subtypeId: "metal_05w",
        params: { resistance: 1000, maxPowerW: 0.5 },
        views: {
          breadboard: { x: 13, y: 10, rotation: 0 },
          schematic: { x: 220, y: 150, rotation: 0, autoPlaced: true },
        },
      },
      r_f: {
        id: "r_f",
        designator: "R2",
        typeId: "passive.resistor",
        subtypeId: "metal_05w",
        params: { resistance: 4700, maxPowerW: 0.5 },
        views: {
          breadboard: { x: 18, y: 8, rotation: 0 },
          schematic: { x: 360, y: 80, rotation: 0, autoPlaced: true },
        },
      },
      u1: {
        id: "u1",
        designator: "U1",
        typeId: "ics.opamp_741",
        params: { gain: 100000, vSatPos: 9, vSatNeg: -9 },
        views: {
          breadboard: { x: 19, y: 12, rotation: 0 },
          schematic: { x: 360, y: 180, rotation: 0, autoPlaced: true },
        },
      },
      gnd1: {
        id: "gnd1",
        designator: "GND",
        typeId: "power.ground",
        params: {},
        views: {
          breadboard: { x: 2, y: 16, rotation: 0 },
          schematic: { x: 80, y: 290, rotation: 0, autoPlaced: true },
        },
      },
    },
    wires: {
      w1: {
        id: "w1",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "sg1", pinId: "pos" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "c4" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#eab308",
        netLabel: "VIN",
      },
      w2: {
        id: "w2",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "sg1", pinId: "neg" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "bn1" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
        netLabel: "GND",
      },
      w3: {
        id: "w3",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "gnd1", pinId: "gnd" },
        to: { kind: "component_pin", componentId: "sg1", pinId: "neg" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
      w4: {
        id: "w4",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "d8" },
        to: { kind: "component_pin", componentId: "u1", pinId: "inn" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#38bdf8",
      },
      w5: {
        id: "w5",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "a9" },
        to: { kind: "component_pin", componentId: "u1", pinId: "inn" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#38bdf8",
      },
      w6: {
        id: "w6",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "a13" },
        to: { kind: "component_pin", componentId: "u1", pinId: "out" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#22d3ee",
        netLabel: "VOUT",
      },
      w7: {
        id: "w7",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "u1", pinId: "inp" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "bn10" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
    },
    firmwareFiles: {},
    scopeProbes: {
      ch1: { kind: "component_pin", componentId: "sg1", pinId: "pos" },
      ch2: { kind: "component_pin", componentId: "u1", pinId: "out" },
    },
  },
  {
    schemaVersion: "2.0.0",
    id: "preset-npn-switch",
    meta: {
      title: {
        en: "NPN Transistor Switch (2N2222)",
        ar: "مفتاح ترانزستور NPN (2N2222)",
      },
      description: {
        en: "Low-current base signal switches a collector LED load using real Ebers-Moll BJT physics in Rust/WASM.",
        ar: "إشارة قاعدة صغيرة تتحكم في تشغيل حمل الليد على المجمّع باستخدام معادلات Ebers-Moll الحقيقية للترانزستور.",
      },
      tags: ["transistor", "bjt", "semiconductor"],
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
      v1: {
        id: "v1",
        designator: "V1",
        typeId: "power.bench_psu",
        params: { voltage: 5 },
        views: {
          breadboard: { x: 1, y: 9, rotation: 0 },
          schematic: { x: 80, y: 180, rotation: 0, autoPlaced: true },
        },
      },
      sw1: {
        id: "sw1",
        designator: "SW1",
        typeId: "controls.switch",
        params: { closed: true },
        views: {
          breadboard: { x: 13, y: 15, rotation: 0 },
          schematic: { x: 180, y: 200, rotation: 0, autoPlaced: true },
        },
      },
      rb: {
        id: "rb",
        designator: "R1",
        typeId: "passive.resistor",
        subtypeId: "carbon_025w",
        params: { resistance: 10000, maxPowerW: 0.25 },
        views: {
          breadboard: { x: 17, y: 15, rotation: 0 },
          schematic: { x: 290, y: 200, rotation: 0, autoPlaced: true },
        },
      },
      rc: {
        id: "rc",
        designator: "R2",
        typeId: "passive.resistor",
        subtypeId: "carbon_025w",
        params: { resistance: 180, maxPowerW: 0.25 },
        views: {
          breadboard: { x: 17, y: 9, rotation: 0 },
          schematic: { x: 420, y: 80, rotation: 90, autoPlaced: true },
        },
      },
      d1: {
        id: "d1",
        designator: "D1",
        typeId: "outputs.led",
        subtypeId: "green_5mm",
        params: { vf: 2.2, maxCurrentA: 0.025 },
        views: {
          breadboard: { x: 22, y: 9, rotation: 0 },
          schematic: { x: 420, y: 150, rotation: 90, autoPlaced: true },
        },
      },
      q1: {
        id: "q1",
        designator: "Q1",
        typeId: "semiconductors.npn_bjt",
        subtypeId: "2n2222",
        params: { beta: 200, is: 1e-14 },
        views: {
          breadboard: { x: 23, y: 15, rotation: 0 },
          schematic: { x: 420, y: 220, rotation: 0, autoPlaced: true },
        },
      },
      gnd1: {
        id: "gnd1",
        designator: "GND",
        typeId: "power.ground",
        params: {},
        views: {
          breadboard: { x: 2, y: 16, rotation: 0 },
          schematic: { x: 80, y: 290, rotation: 0, autoPlaced: true },
        },
      },
    },
    wires: {
      w1: {
        id: "w1",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "v1", pinId: "pos" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "tp1" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#ef4444",
        netLabel: "VCC_5V",
      },
      w2: {
        id: "w2",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "v1", pinId: "neg" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "bn1" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
        netLabel: "GND",
      },
      w3: {
        id: "w3",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "gnd1", pinId: "gnd" },
        to: { kind: "component_pin", componentId: "v1", pinId: "neg" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
      w4: {
        id: "w4",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "tp6" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "a8" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#ef4444",
      },
      w5: {
        id: "w5",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "tp3" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "f4" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#ef4444",
      },
      w6: {
        id: "w6",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "g6" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "g8" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#f59e0b",
      },
      w7: {
        id: "w7",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "g12" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "g15" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#38bdf8",
      },
      w8: {
        id: "w8",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "d12" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "d13" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#22c55e",
      },
      w9: {
        id: "w9",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "e14" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "f14" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#22c55e",
      },
      w10: {
        id: "w10",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "j16" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "bn14" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
    },
    firmwareFiles: {},
    scopeProbes: {
      ch1: { kind: "component_pin", componentId: "q1", pinId: "b" },
      ch2: { kind: "component_pin", componentId: "q1", pinId: "c" },
    },
  },
  {
    schemaVersion: "2.0.0",
    id: "preset-arduino-avr8js",
    meta: {
      title: {
        en: "Arduino Uno Real AVR Emulation (avr8js + Serial)",
        ar: "أردوينو أونو بمحاكاة هاردوير حقيقية (avr8js + Serial)",
      },
      description: {
        en: "ATmega328P running actual AVR machine code on avr8js @ 16MHz, driving Pin 13 through 25Ω GPIO PinDriver into R1=220Ω + LED with live UART Serial Monitor and WebSerial Flash.",
        ar: "معالج ATmega328P ينفّذ تعليمات AVR الحقيقية بتردد 16MHz، يشغل الليد على Pin 13 عبر نموذج مقاومة داخلية 25Ω مع Serial Monitor حقيقي وإمكانية الرفع عبر WebSerial.",
      },
      tags: ["arduino", "avr8js", "mcu", "serial"],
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
        views: { breadboard: { x: 16, y: 4, rotation: 0 } },
      },
      uno1: {
        id: "uno1",
        designator: "UNO1",
        typeId: "mcu.arduino_uno",
        params: { clockMHz: 16 },
        views: {
          breadboard: { x: 1, y: 6, rotation: 0 },
          schematic: { x: 120, y: 140, rotation: 0, autoPlaced: true },
        },
      },
      r1: {
        id: "r1",
        designator: "R1",
        typeId: "passive.resistor",
        subtypeId: "carbon_025w",
        params: { resistance: 220, maxPowerW: 0.25 },
        views: {
          breadboard: { x: 24, y: 10, rotation: 0 },
          schematic: { x: 340, y: 140, rotation: 0, autoPlaced: true },
        },
      },
      d1: {
        id: "d1",
        designator: "D1",
        typeId: "outputs.led",
        subtypeId: "green_5mm",
        params: { vf: 2.2, maxCurrentA: 0.025 },
        views: {
          breadboard: { x: 30, y: 10, rotation: 0 },
          schematic: { x: 460, y: 180, rotation: 90, autoPlaced: true },
        },
      },
    },
    wires: {
      w1: {
        id: "w1",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "uno1", pinId: "d13" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "a7" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#22c55e",
        netLabel: "D13",
      },
      w2: {
        id: "w2",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "b11" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "b13" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#f59e0b",
      },
      w3: {
        id: "w3",
        view: "breadboard",
        from: { kind: "breadboard_hole", boardId: "bb1", holeId: "a14" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "tn10" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
      },
      w4: {
        id: "w4",
        view: "breadboard",
        from: { kind: "component_pin", componentId: "uno1", pinId: "gnd" },
        to: { kind: "breadboard_hole", boardId: "bb1", holeId: "tn1" },
        waypoints: [],
        routingStyle: "orthogonal_90",
        color: "#1e293b",
        netLabel: "GND",
      },
    },
    firmwareFiles: {
      uno1: {
        componentId: "uno1",
        board: "arduino:avr:uno",
        sourceCode: BLINK_SERIAL_INO,
        presetFirmwareId: "blink_serial",
      },
    },
    scopeProbes: {
      ch1: { kind: "component_pin", componentId: "uno1", pinId: "d13" },
      ch2: { kind: "component_pin", componentId: "d1", pinId: "anode" },
    },
  },
];
