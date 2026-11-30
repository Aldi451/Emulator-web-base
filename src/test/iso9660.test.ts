import { describe, expect, it } from 'vitest';
import { openDisc, normalizeBoot2, extractSerial, regionForSerial } from '../core/iso9660';
import { makeIsoImage, makeSystemCnf } from './fixtures';
import { makeMinimalElf } from './elfFixture';

function makeBlob(): Blob {
  const elf = makeMinimalElf();
  return new Blob([makeIsoImage(elf).slice().buffer]);
}

describe('normalizeBoot2', () => {
  it('strips drive prefix and version suffix', () => {
    expect(normalizeBoot2('cdrom0:\\SLUS_203.12;1')).toBe('/SLUS_203.12');
    expect(normalizeBoot2('cdrom0:/SLUS_203.12;1')).toBe('/SLUS_203.12');
    expect(normalizeBoot2('\\BOOT\\BOOT.ELF;1')).toBe('/BOOT/BOOT.ELF');
  });
  it('handles already-absolute paths', () => {
    expect(normalizeBoot2('/SLUS_203.12')).toBe('/SLUS_203.12');
  });
  it('returns null for empty input', () => {
    expect(normalizeBoot2(undefined)).toBeNull();
  });
});

describe('serial helpers', () => {
  it('extracts PS2 serials in both separator styles', () => {
    expect(extractSerial('/SLUS_203.12')).toBe('SLUS-203.12');
    expect(extractSerial('/SLES-502.34')).toBe('SLES-502.34');
    expect(extractSerial('/homebrew.elf')).toBeNull();
  });
  it('maps region prefixes', () => {
    expect(regionForSerial('SLUS-203.12')).toBe('NTSC-U');
    expect(regionForSerial('SLES-111.11')).toBe('PAL');
    expect(regionForSerial('SLPS-222.22')).toBe('NTSC-J');
    expect(regionForSerial('XYZ-000.00')).toBe('Unknown');
  });
});

describe('openDisc', () => {
  it('parses PVD, walks directories and reads SYSTEM.CNF', async () => {
    const image = await openDisc(makeBlob());
    expect(image.info.volumeId).toBe('TEST_GAME');
    expect(image.info.systemId.trim()).toBe('PLAYSTATION');
    expect(image.info.sectorSize).toBe(2048);
    expect(image.info.fileCount).toBe(2);
    expect(image.info.systemCnf).not.toBeNull();
    expect(image.info.systemCnf?.['VMODE']).toBe('NTSC');
    expect(image.info.bootElf).toBe('/SLUS_203.12');
    expect(image.info.serial).toBe('SLUS-203.12');
    expect(image.info.region).toBe('NTSC-U');
  });

  it('lists entries and extracts files byte-identically', async () => {
    const image = await openDisc(makeBlob());
    const paths = image.entries.map((e) => e.path);
    expect(paths).toContain('/SYSTEM.CNF');
    expect(paths).toContain('/SLUS_203.12');

    const cnf = await image.readText('/SYSTEM.CNF');
    expect(cnf).toBe(makeSystemCnf());

    const elfEntry = image.find('/SLUS_203.12');
    expect(elfEntry).toBeDefined();
    const elfBytes = await image.readFile(elfEntry!);
    expect(elfBytes[0]).toBe(0x7f);
    expect(elfBytes[1]).toBe(0x45); // 'E'
    expect(new TextDecoder().decode(elfBytes.subarray(0, 4))).toBe('\x7fELF');
  });

  it('rejects non-ISO content with a clear error', async () => {
    const bogus = new Blob([new Uint8Array(64 * 2048)]);
    await expect(openDisc(bogus)).rejects.toThrow(/ISO9660/i);
  });
});
