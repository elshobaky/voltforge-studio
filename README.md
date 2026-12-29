# VoltForge Studio — Next-Gen Circuit Simulator (Rust/WASM + avr8js)

Interactive breadboard & bi-directional schematic circuit simulator powered by a **Rust → WebAssembly Modified Nodal Analysis (MNA)** physics engine and real **ATmega328P (`avr8js`)** hardware emulation.

**Live Demo:** https://voltforge-studio.cloud.run (backup: https://voltforge-studio-884329742006.europe-west2.run.app)

## Highlights
- **Rust/WASM MNA Physics Engine (`packages/solver-wasm`):**
  - Modified Nodal Analysis (MNA) with Trapezoidal integration for capacitors & inductors.
  - Exact Newton-Raphson non-linear solver for Diodes, LEDs, NPN BJTs (Ebers-Moll), and rail-clamped Op-Amps (LM741).
  - Real-time thermal dissipation & burnout physics ($\frac{dT}{dt} = \frac{P - (T - T_{amb})/R_{th}}{C_{th}}$).
  - Native complex AC frequency sweep (**Bode Plotter** with interpolated `-3dB` cutoff marker).
- **Real Arduino Uno Hardware Emulation (`packages/mcu-runtime`):**
  - Executes real ATmega328P instructions at 16 MHz via **`avr8js`** with realistic `25Ω` GPIO `PinDriver` modeling and Hardware `USART0` Serial Monitor.
  - Built-in **WebSerial STK500v1** flasher to upload firmware directly from the browser to a physical Arduino Uno via USB.
  - Companion `arduino-cli` compilation microservice (`services/compiler-api`) with SHA-256 build cache & `Dockerfile`.
- **Single Source of Truth (`packages/core-schema` & `packages/schematic-engine`):**
  - Union-Find Netlist Extractor keeping the 60 FPS Canvas2D BB-400 Breadboard and Live Bi-Directional Schematic synchronized.
  - One-click export to **SVG**, **SPICE `.cir`**, **JSON**, and **BOM**.
- **Full Arabic (RTL) & English (LTR)** localization with Dark & Light themes.

## Monorepo Structure
```text
circuit-sim/
├── apps/web/                   # React + Vite + Canvas 2D + Web Worker UI
├── packages/
│   ├── core-schema/            # Single Source of Truth schema, BB-400 geometry, Union-Find netlist, presets
│   ├── component-registry/     # Data-driven component manifests & Canvas 2D parametric renderer
│   ├── solver-wasm/            # Pure Rust -> WebAssembly MNA, Thermal & AC Bode solver
│   ├── mcu-runtime/            # avr8js ATmega328P emulator, AVR assembler & WebSerial STK500 flasher
│   └── schematic-engine/       # Live bi-directional IEC/IEEE schematic renderer & SVG exporter
├── services/compiler-api/      # Node.js + arduino-cli compilation API + Dockerfile
└── cloud-run-dist/             # Zero-dependency Node.js 22 Cloud Run production server
```

## Quick Start
```bash
# 1. Install workspace dependencies
pnpm install

# 2. Run Rust physics verification tests
pnpm run test:rust

# 3. Compile Rust MNA solver to WebAssembly
pnpm run build:wasm

# 4. Run VoltForge Studio locally
pnpm run dev
```
