/**
 * Synthetic ISO9660 image builder for unit tests.
 * Layout: PVD @ sector 16, root directory @ sector 20,
 * SYSTEM.CNF @ 21, SLUS_203.12 (real ELF bytes) @ 22..23.
 */

export function sector(index: number): number {
  return index * 2048;
}

export function makeDirectoryRecord(
  extentLba: number,
  dataLength: number,
  flags: number,
  name: Uint8Array | number,
): Uint8Array {
  const nameBytes = typeof name === 'number' ? new Uint8Array([name]) : name;
  const nameLength = nameBytes.length;
  let length = 33 + nameLength;
  if (nameLength % 2 === 0) length += 1; // padding byte keeps records even-aligned
  const record = new Uint8Array(length);
  const view = new DataView(record.buffer);
  record[0] = length;
  record[1] = 0;
  view.setUint32(2, extentLba, true);
  view.setUint32(6, extentLba, false);
  view.setUint32(10, dataLength, true);
  view.setUint32(14, dataLength, false);
  record[18] = 126; // 2026 - 1900
  record[19] = 1;
  record[20] = 1;
  record[21] = 0;
  record[22] = 0;
  record[23] = 0;
  record[24] = 0;
  record[25] = flags;
  record[28] = 1; record[29] = 0; // volume sequence number, both-endian
  record[32] = nameLength;
  record.set(nameBytes, 33);
  return record;
}

export function makeSystemCnf(): string {
  return 'BOOT2 = cdrom0:\\SLUS_203.12;1\nVER = 1.00\nVMODE = NTSC\n';
}

export function makeIsoImage(elfBytes: Uint8Array): Uint8Array {
  const sectors = 32;
  const image = new Uint8Array(sectors * 2048);
  const cnf = new TextEncoder().encode(makeSystemCnf());

  // ---- PVD @ sector 16
  const pvd = sector(16);
  image[pvd] = 1;
  image.set(new TextEncoder().encode('CD001'), pvd + 1);
  image[pvd + 6] = 1;
  const writeAscii = (offset: number, text: string, pad: number) => {
    const encoded = new TextEncoder().encode(text);
    image.set(encoded.subarray(0, pad), pvd + offset);
    for (let i = encoded.length; i < pad; i++) image[pvd + offset + i] = 0x20; // space padding
  };
  writeAscii(8, 'PLAYSTATION', 32);
  writeAscii(40, 'TEST_GAME', 32);
  const pvdView = new DataView(image.buffer, pvd);
  pvdView.setUint32(80, sectors, true);
  pvdView.setUint32(84, sectors, false);
  // Logical block size (both-endian u16) @ 128
  pvdView.setUint16(128, 2048, true);
  pvdView.setUint16(130, 2048, false);
  // Root directory record @ 156 — flags = 0x02 (directory), extent = sector 20
  const rootRecord = makeDirectoryRecord(20, 2048, 0x02, 0x00);
  image.set(rootRecord, pvd + 156);

  // ---- Root directory @ sector 20
  const root = sector(20);
  let cursor = 0;
  const dot = makeDirectoryRecord(20, 2048, 0x02, 0x00);
  const dotdot = makeDirectoryRecord(20, 2048, 0x02, 0x01);
  image.set(dot, root + cursor); cursor += dot.length;
  image.set(dotdot, root + cursor); cursor += dotdot.length;
  for (const [name, extent, size] of [
    ['SYSTEM.CNF;1', 21, cnf.length],
    ['SLUS_203.12;1', 22, elfBytes.length],
  ] as const) {
    const record = makeDirectoryRecord(extent, size, 0x00, new TextEncoder().encode(name));
    image.set(record, root + cursor);
    cursor += record.length;
  }

  // ---- File extents
  image.set(cnf, sector(21));
  image.set(elfBytes, sector(22));

  return image;
}
