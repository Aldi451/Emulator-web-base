/**
 * Regenerates samples/TEST_GAME.iso — a 64 KiB synthetic PS2 disc image
 * containing SYSTEM.CNF (BOOT2=cdrom0:\SLUS_203.12;1) and a tiny synthetic
 * EM_MIPS ELF at /SLUS_203.12. It contains no real game code or assets.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { makeIsoImage } from '../src/test/fixtures';
import { makeMinimalElf } from '../src/test/elfFixture';

const elf = makeMinimalElf();
const iso = makeIsoImage(elf);
mkdirSync('samples', { recursive: true });
writeFileSync('samples/TEST_GAME.iso', iso);
console.log(`samples/TEST_GAME.iso written (${iso.length} bytes, synthetic ELF ${elf.length} bytes)`);
