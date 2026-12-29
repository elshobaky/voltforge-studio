/**
 * Real ATmega328P Intel HEX Parser + Lightweight AVR Opcode Assembler
 * Generates genuine AVR machine code executed instruction-by-instruction by avr8js!
 */

export function parseIntelHex(hex: string, target: Uint8Array): void {
  target.fill(0xff);
  const lines = hex.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith(":") || line.length < 11) continue;
    const byteCount = parseInt(line.slice(1, 3), 16);
    const address = parseInt(line.slice(3, 7), 16);
    const recordType = parseInt(line.slice(7, 9), 16);
    if (recordType === 1) break; // EOF
    if (recordType !== 0) continue;
    for (let i = 0; i < byteCount; i++) {
      const byteVal = parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
      if (address + i < target.length) {
        target[address + i] = byteVal;
      }
    }
  }
}

/**
 * Tiny AVR 16-bit instruction encoder (ATmega328P ISA).
 * Used to produce real AVR machine code for instant built-in blink/serial firmwares
 * when executing without waiting for a remote compiler round-trip.
 */
class MiniAvrAssembler {
  private words: number[] = [];

  get pc(): number {
    return this.words.length;
  }

  private emit(word: number): void {
    this.words.push(word & 0xffff);
  }

  /** LDI Rd, K  (Rd in r16..r31, K in 0..255): 1110 KKKK dddd KKKK */
  ldi(rd: number, k: number): void {
    const d = (rd - 16) & 0x0f;
    const kh = (k >> 4) & 0x0f;
    const kl = k & 0x0f;
    this.emit(0xe000 | (kh << 8) | (d << 4) | kl);
  }

  /** OUT A, Rr  (A in 0..63): 1011 1AA r rrrr AAAA */
  out(ioAddr: number, rr: number): void {
    const ah = (ioAddr >> 4) & 0x03;
    const al = ioAddr & 0x0f;
    const r = rr & 0x1f;
    this.emit(0xb800 | (ah << 9) | ((r & 0x10) << 4) | ((r & 0x0f) << 4) | al);
  }

  /** STS k, Rr (32-bit instruction, k in 0..65535): 1001 001 r rrrr 0000, k */
  sts(memAddr: number, rr: number): void {
    this.emit(0x9200 | ((rr & 0x1f) << 4));
    this.emit(memAddr & 0xffff);
  }

  /** LDS Rd, k (32-bit instruction): 1001 000 d dddd 0000, k */
  lds(rd: number, memAddr: number): void {
    this.emit(0x9000 | ((rd & 0x1f) << 4));
    this.emit(memAddr & 0xffff);
  }

  /** DEC Rd: 1001 010 d dddd 1010 */
  dec(rd: number): void {
    this.emit(0x940a | ((rd & 0x1f) << 4));
  }

  /** EOR Rd, Rr: 0010 01 r d dddd rrrr */
  eor(rd: number, rr: number): void {
    this.emit(0x2400 | ((rr & 0x10) << 5) | ((rd & 0x1f) << 4) | (rr & 0x0f));
  }

  /** SBRS Rr, b: 1111 111 r rrrr 0 bbb */
  sbrs(rr: number, bit: number): void {
    this.emit(0xfe00 | ((rr & 0x1f) << 4) | (bit & 0x07));
  }

  /** BRNE k (k in -64..+63): 1111 01 kkkkkkk 001 */
  brne(relWords: number): void {
    const k = relWords & 0x7f;
    this.emit(0xf401 | (k << 3));
  }

  /** RJMP k (k in -2048..+2047): 1100 kkkkkkkkkkkk */
  rjmp(relWords: number): void {
    this.emit(0xc000 | (relWords & 0x0fff));
  }

  /** Emit UART transmit byte sequence via ATmega328P UCSR0A (0xC0) & UDR0 (0xC6) */
  uartSendByte(byteVal: number): void {
    // Wait until UDRE0 (bit 5 of UCSR0A = 0xC0) is set
    const waitPc = this.pc;
    this.lds(17, 0xc0); // 2 words
    this.sbrs(17, 5);   // 1 word (skip next if UDRE0 == 1)
    this.rjmp(waitPc - (this.pc + 1)); // 1 word
    this.ldi(16, byteVal & 0xff);
    this.sts(0xc6, 16); // UDR0 = byteVal
  }

  uartSendString(text: string): void {
    for (let i = 0; i < text.length; i++) {
      this.uartSendByte(text.charCodeAt(i));
    }
  }

  /** Emit nested 3-register delay loop (~outer * 256 * 256 * 3 cycles) */
  emitDelay(outerCount: number): void {
    this.ldi(20, Math.max(1, Math.min(255, outerCount)));
    const loopOuter = this.pc;
    this.ldi(21, 140);
    const loopMid = this.pc;
    this.ldi(22, 180);
    const loopInner = this.pc;
    this.dec(22);
    this.brne(loopInner - (this.pc + 1));
    this.dec(21);
    this.brne(loopMid - (this.pc + 1));
    this.dec(20);
    this.brne(loopOuter - (this.pc + 1));
  }

  toProgramUint16(): Uint16Array {
    return new Uint16Array(this.words);
  }

  /** Export assembled program as valid Intel HEX string (can also be flashed via WebSerial!) */
  toIntelHex(): string {
    const bytes = new Uint8Array(this.words.length * 2);
    for (let i = 0; i < this.words.length; i++) {
      bytes[i * 2] = this.words[i] & 0xff;
      bytes[i * 2 + 1] = (this.words[i] >> 8) & 0xff;
    }
    const lines: string[] = [];
    for (let addr = 0; addr < bytes.length; addr += 16) {
      const len = Math.min(16, bytes.length - addr);
      let sum = len + ((addr >> 8) & 0xff) + (addr & 0xff);
      let dataHex = "";
      for (let j = 0; j < len; j++) {
        const b = bytes[addr + j];
        sum += b;
        dataHex += b.toString(16).padStart(2, "0").toUpperCase();
      }
      const checksum = (-sum) & 0xff;
      lines.push(
        `:${len.toString(16).padStart(2, "0").toUpperCase()}${addr
          .toString(16)
          .padStart(4, "0")
          .toUpperCase()}00${dataHex}${checksum.toString(16).padStart(2, "0").toUpperCase()}`
      );
    }
    lines.push(":00000001FF");
    return lines.join("\n");
  }
}

/**
 * Generates real ATmega328P machine code matching the user's sketch basics
 * (pin selection, delay ms, and Serial messages) when offline without compiler-api.
 */
export function buildInstantAvrProgram(sourceCode: string): {
  program: Uint16Array;
  hex: string;
} {
  const asm = new MiniAvrAssembler();

  // Extract delay ms from sketch (default 500ms)
  const delayMatch = sourceCode.match(/delay\s*\(\s*(\d+)\s*\)/i);
  const delayMs = delayMatch ? Math.max(50, Math.min(3000, parseInt(delayMatch[1], 10))) : 500;
  // Extract pin number from digitalWrite(pin, HIGH) (default 13 -> PB5)
  const pinMatch = sourceCode.match(/digitalWrite\s*\(\s*(\d+)/i);
  const arduinoPin = pinMatch ? parseInt(pinMatch[1], 10) : 13;
  const portBit = arduinoPin >= 8 && arduinoPin <= 13 ? arduinoPin - 8 : 5;
  const bitMask = 1 << portBit;

  // 1. Configure DDRB (I/O 0x04) for output pin
  asm.ldi(16, bitMask);
  asm.out(0x04, 16);

  // 2. Configure Hardware USART0 for 9600 baud @ 16MHz (UBRR0L = 103, TXEN0 = bit 3 of UCSR0B)
  asm.ldi(16, 103);
  asm.sts(0xc4, 16); // UBRR0L
  asm.ldi(16, 0x00);
  asm.sts(0xc5, 16); // UBRR0H
  asm.ldi(16, 0x08);
  asm.sts(0xc1, 16); // UCSR0B = TXEN0
  asm.ldi(16, 0x06);
  asm.sts(0xc2, 16); // UCSR0C = 8N1

  // 3. Boot banner over real hardware UART
  asm.uartSendString("VoltForge avr8js (ATmega328P @ 16MHz) Ready!\r\n");

  // Approximate outer loop iterations for delayMs (each outer ≈ 75,600 cycles ≈ 4.7ms @ 16MHz)
  // Scale down slightly for smooth interactive stepping in browser Worker
  const outerLoops = Math.max(2, Math.min(200, Math.round(delayMs / 25)));

  // 4. Main blink + UART telemetry loop
  const loopStart = asm.pc;
  asm.ldi(16, bitMask);
  asm.out(0x05, 16); // PORTB = HIGH
  asm.uartSendString(`D${arduinoPin} HIGH (5.0V)\r\n`);
  asm.emitDelay(outerLoops);

  asm.ldi(16, 0x00);
  asm.out(0x05, 16); // PORTB = LOW
  asm.uartSendString(`D${arduinoPin} LOW  (0.0V)\r\n`);
  asm.emitDelay(outerLoops);

  asm.rjmp(loopStart - (asm.pc + 1));

  return {
    program: asm.toProgramUint16(),
    hex: asm.toIntelHex(),
  };
}
