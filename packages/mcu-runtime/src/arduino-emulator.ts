import {
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  CPU,
  PinState,
  avrInstruction,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  usart0Config,
} from "avr8js";
import { buildInstantAvrProgram, parseIntelHex } from "./avr-firmware";

export interface McuPinOutput {
  voltage: number;
  isOutput: boolean;
}

export class ArduinoUnoEmulator {
  public readonly cpu: CPU;
  public readonly portB: AVRIOPort;
  public readonly portC: AVRIOPort;
  public readonly portD: AVRIOPort;
  public readonly usart: AVRUSART;
  public readonly timer0: AVRTimer;
  private readonly programBytes = new Uint8Array(32768);
  private readonly programWords = new Uint16Array(this.programBytes.buffer);
  private serialBuffer = "";
  private serialLines: string[] = [];
  public pinStates: Record<string, McuPinOutput> = {};
  public lastHex = "";

  constructor(sourceOrHex?: { sourceCode?: string; compiledHex?: string }) {
    this.cpu = new CPU(this.programWords);
    this.portB = new AVRIOPort(this.cpu, portBConfig);
    this.portC = new AVRIOPort(this.cpu, portCConfig);
    this.portD = new AVRIOPort(this.cpu, portDConfig);
    this.timer0 = new AVRTimer(this.cpu, timer0Config);
    this.usart = new AVRUSART(this.cpu, usart0Config, 16e6);

    const refreshPortB = () => {
      // Arduino Uno Port B maps PB0..PB5 -> D8..D13
      for (let bit = 0; bit <= 5; bit++) {
        const pinId = `d${8 + bit}`;
        const st = this.portB.pinState(bit);
        this.pinStates[pinId] = {
          voltage: st === PinState.High ? 5.0 : 0.0,
          isOutput: st === PinState.High || st === PinState.Low,
        };
      }
    };

    this.portB.addListener(refreshPortB);
    refreshPortB();

    this.usart.onByteTransmit = (value: number) => {
      const ch = String.fromCharCode(value);
      if (ch === "\n") {
        const line = this.serialBuffer.replace(/\r$/, "");
        if (line.length > 0) {
          this.serialLines.push(line);
        }
        this.serialBuffer = "";
      } else {
        this.serialBuffer += ch;
      }
    };

    if (sourceOrHex?.compiledHex) {
      this.loadHex(sourceOrHex.compiledHex);
    } else if (sourceOrHex?.sourceCode) {
      this.loadSourceOffline(sourceOrHex.sourceCode);
    }
  }

  public loadHex(hex: string): void {
    this.lastHex = hex;
    parseIntelHex(hex, this.programBytes);
    this.cpu.reset();
  }

  public loadSourceOffline(sourceCode: string): void {
    const built = buildInstantAvrProgram(sourceCode);
    this.lastHex = built.hex;
    this.programWords.fill(0xffff);
    this.programWords.set(built.program, 0);
    this.cpu.reset();
  }

  /** Advance ATmega328P CPU by `cycles` clock ticks */
  public stepCycles(cycles: number): void {
    const target = this.cpu.cycles + cycles;
    while (this.cpu.cycles < target) {
      avrInstruction(this.cpu);
      this.cpu.tick();
    }
  }

  /** Drain newly transmitted UART lines since last call */
  public drainSerialLines(): string[] {
    if (this.serialLines.length === 0) return [];
    const out = this.serialLines.slice();
    this.serialLines.length = 0;
    return out;
  }
}
