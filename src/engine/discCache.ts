/**
 * discCache.ts — LRU sector cache for the wasm disc-streaming contract.
 *
 * Upstream (js/play_browser/DiscImageDevice.ts) issues one Blob.slice() per
 * emulator read. PS2 DVD streaming is sequential and sector-aligned, so we
 * fetch whole 2048-byte sectors once, cache them with LRU eviction, and
 * assemble arbitrary small reads from cache. Large sequential reads bypass.
 */

const DEFAULT_CAPACITY = 1024; // 1024 × 2 KiB = 2 MiB

export class SectorCache {
  private readonly cache = new Map<number, Uint8Array>();
  constructor(
    private readonly sectorSize = 2048,
    private readonly capacity = DEFAULT_CAPACITY,
  ) {}

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }

  private touch(lba: number, sector: Uint8Array): Uint8Array {
    this.cache.delete(lba);
    this.cache.set(lba, sector);
    if (this.cache.size > this.capacity) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return sector;
  }

  /** Read `length` bytes starting at absolute `offset`. */
  async read(blob: Blob, offset: number, length: number): Promise<Uint8Array> {
    const result = new Uint8Array(length);
    if (length === 0) return result;

    // Big reads (> 8 sectors) stream straight from the blob — no cache pollution.
    if (length > this.sectorSize * 8) {
      return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
    }

    let written = 0;
    while (written < length) {
      const absolute = offset + written;
      const lba = Math.floor(absolute / this.sectorSize);
      const sectorStart = lba * this.sectorSize;
      let sector = this.cache.get(lba);
      if (!sector) {
        const raw = await blob.slice(sectorStart, Math.min(blob.size, sectorStart + this.sectorSize)).arrayBuffer();
        sector = new Uint8Array(raw);
        if (raw.byteLength < this.sectorSize) {
          // Partial tail sector — do not cache, just use it.
        } else {
          sector = this.touch(lba, sector);
        }
      } else {
        this.touch(lba, sector);
      }
      const innerOffset = absolute - sectorStart;
      const take = Math.min(length - written, sector.length - innerOffset);
      if (take <= 0) break;
      result.set(sector.subarray(innerOffset, innerOffset + take), written);
      written += take;
    }
    return result;
  }
}
