/// <reference path="./runtime.d.ts" />
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Growable little-endian byte buffer for the binary form of schema values (networking, snapshots). */
export class ByteWriter {
  private buffer = new ArrayBuffer(64);
  private view = new DataView(this.buffer);
  private offset = 0;

  u8(value: number): void {
    this.reserve(1);
    this.view.setUint8(this.offset, value);
    this.offset += 1;
  }

  i32(value: number): void {
    this.reserve(4);
    this.view.setInt32(this.offset, value, true);
    this.offset += 4;
  }

  u32(value: number): void {
    this.reserve(4);
    this.view.setUint32(this.offset, value, true);
    this.offset += 4;
  }

  f32(value: number): void {
    this.reserve(4);
    this.view.setFloat32(this.offset, value, true);
    this.offset += 4;
  }

  /** Unsigned integer in 7-bit groups: small counts take one byte. */
  varuint(value: number): void {
    let rest = value >>> 0;
    while (rest >= 0x80) {
      this.u8((rest & 0x7f) | 0x80);
      rest >>>= 7;
    }
    this.u8(rest);
  }

  string(value: string): void {
    const bytes = encoder.encode(value);
    this.varuint(bytes.length);
    this.reserve(bytes.length);
    new Uint8Array(this.buffer, this.offset, bytes.length).set(bytes);
    this.offset += bytes.length;
  }

  /** A copy of the bytes written so far. */
  bytes(): Uint8Array {
    return new Uint8Array(this.buffer.slice(0, this.offset));
  }

  private reserve(size: number): void {
    const needed = this.offset + size;
    if (needed <= this.buffer.byteLength) return;
    const grown = new ArrayBuffer(Math.max(needed, this.buffer.byteLength * 2));
    new Uint8Array(grown).set(new Uint8Array(this.buffer, 0, this.offset));
    this.buffer = grown;
    this.view = new DataView(grown);
  }
}

export class ByteReader {
  private readonly view: DataView;
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  u8(): number {
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  i32(): number {
    const value = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }

  u32(): number {
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  f32(): number {
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }

  varuint(): number {
    let value = 0;
    let shift = 0;
    for (;;) {
      const byte = this.u8();
      value |= (byte & 0x7f) << shift;
      if (byte < 0x80) return value >>> 0;
      shift += 7;
    }
  }

  string(): string {
    const length = this.varuint();
    const text = decoder.decode(this.bytes.subarray(this.offset, this.offset + length));
    this.offset += length;
    return text;
  }
}
