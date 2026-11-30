import { describe, expect, it } from 'vitest';
import { decodeInstruction, disassemble } from '../core/r5900';

const ADDR = 0x00100000;

// Helper to assemble words from fields (MIPS layout, little-endian irrelevant here).
const word = (op: number, rs = 0, rt = 0, rd = 0, sa = 0, funct = 0) =>
  ((op << 26) | (rs << 21) | (rt << 16) | (rd << 11) | (sa << 6) | funct) >>> 0;

describe('base MIPS IV decoding', () => {
  it('decodes NOP (0x00000000)', () => {
    expect(decodeInstruction(0x00000000, ADDR)).toBe('nop');
  });

  it('decodes ALU ops', () => {
    // addu $t0, $s0, $s1 → op 0, rs=16, rt=17, rd=8, funct 0x21
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x21), ADDR)).toBe('addu $t0, $s0, $s1');
    // subu $t0, $s0, $s1
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x23), ADDR)).toBe('subu $t0, $s0, $s1');
    // and/or/xor/nor
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x24), ADDR)).toBe('and $t0, $s0, $s1');
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x25), ADDR)).toBe('or $t0, $s0, $s1');
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x26), ADDR)).toBe('xor $t0, $s0, $s1');
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x27), ADDR)).toBe('nor $t0, $s0, $s1');
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x2a), ADDR)).toBe('slt $t0, $s0, $s1');
  });

  it('decodes shifts (incl. 64-bit)', () => {
    expect(decodeInstruction(word(0x00, 0, 8, 9, 4, 0x00), ADDR)).toBe('sll $t1, $t0, 4');
    expect(decodeInstruction(word(0x00, 0, 8, 9, 3, 0x03), ADDR)).toBe('sra $t1, $t0, 3');
    expect(decodeInstruction(word(0x00, 0, 8, 9, 5, 0x3c), ADDR)).toBe('dsll32 $t1, $t0, 5');
  });

  it('decodes HI/LO and mult/div (32 and 64-bit)', () => {
    expect(decodeInstruction(word(0x00, 16, 17, 0, 0, 0x10), ADDR)).toBe('mfhi $zero');
    expect(decodeInstruction(word(0x00, 16, 17, 8, 0, 0x12), ADDR)).toBe('mflo $t0');
    expect(decodeInstruction(word(0x00, 16, 17, 0, 0, 0x18), ADDR)).toBe('mult $s0, $s1');
    expect(decodeInstruction(word(0x00, 16, 17, 0, 0, 0x1c), ADDR)).toBe('dmult $s0, $s1');
    expect(decodeInstruction(word(0x00, 16, 17, 0, 0, 0x1a), ADDR)).toBe('div $s0, $s1');
  });

  it('decodes branches with computed targets', () => {
    // beq $s0, $s1, +8 → target = addr + 4 + 8
    const beq = word(0x04, 16, 17, 0, 0, 0) | 0x00000002; // imm = 2 → +8 bytes
    expect(decodeInstruction(beq >>> 0, ADDR)).toBe(`beq $s0, $s1, 0x${(ADDR + 4 + 8).toString(16).toUpperCase().padStart(8, '0')}`);
    // jr $ra
    expect(decodeInstruction(0x03e00008, ADDR)).toBe('jr $ra');
    // bltz $t0, +8 (REGIMM subop 0x00)
    expect(decodeInstruction(word(0x01, 8, 0x00) | 0x0002, ADDR)).toBe(`bltz $t0, 0x${(ADDR + 12).toString(16).toUpperCase().padStart(8, '0')}`);
  });

  it('decodes jumps (region-aligned target)', () => {
    // j 0x00100040: index = (0x00100040 >> 2) & 0x03ffffff = 0x00040010
    const j = ((0x02 << 26) | 0x00040010) >>> 0;
    expect(decodeInstruction(j, ADDR)).toBe('j 0x00100040');
    const jal = ((0x03 << 26) | 0x00040010) >>> 0;
    expect(decodeInstruction(jal, ADDR)).toBe('jal 0x00100040');
  });

  it('decodes immediate ALU & LUI', () => {
    // addiu $t0, $sp, -0x20 → imm = 0xffe0
    expect(decodeInstruction(word(0x09, 29, 8, 0, 0, 0) | 0xffe0, ADDR)).toBe('addiu $t0, $sp, -0x20');
    // lui $t0, 0xDEAD → op 0x0f (0x3C000000) | rt=8<<16 | imm
    expect(decodeInstruction(0x3c08dead, ADDR)).toBe('lui $t0, 0xDEAD');
    // andi $t0, $a0, 0x00ff
    expect(decodeInstruction((word(0x0c, 4, 8) | 0x00ff) >>> 0, ADDR)).toBe('andi $t0, $a0, 0x00FF');
  });

  it('decodes loads/stores incl. EE quadword ops', () => {
    expect(decodeInstruction((word(0x23, 29, 8) | 0x10) >>> 0, ADDR)).toBe('lw $t0, 0x10($sp)');
    expect(decodeInstruction((word(0x2b, 29, 8) | 0x10) >>> 0, ADDR)).toBe('sw $t0, 0x10($sp)');
    // lq $t0, 0x40($sp): op 0x1e
    expect(decodeInstruction(word(0x1e, 29, 8, 0, 0, 0) | 0x40, ADDR)).toBe('lq $t0, 0x40($sp)');
    expect(decodeInstruction(word(0x1f, 29, 8, 0, 0, 0) | 0x50, ADDR)).toBe('sq $t0, 0x50($sp)');
    // ld/sd
    expect(decodeInstruction(word(0x37, 29, 8, 0, 0, 0) | 0x18, ADDR)).toBe('ld $t0, 0x18($sp)');
    expect(decodeInstruction(word(0x3f, 29, 8, 0, 0, 0) | 0x18, ADDR)).toBe('sd $t0, 0x18($sp)');
  });
});

describe('EE-specific MMI decoding', () => {
  const mmi = (funct6: number, sub: number, rs = 0, rt = 0, rd = 0) =>
    ((0x1c << 26) | (rs << 21) | (rt << 16) | (rd << 11) | (sub << 6) | funct6) >>> 0;

  it('decodes MADD/MADDU', () => {
    expect(decodeInstruction(mmi(0x00, 0, 16, 17, 8), ADDR)).toBe('madd $t0, $s0, $s1');
    expect(decodeInstruction(mmi(0x01, 0, 16, 17, 8), ADDR)).toBe('maddu $t0, $s0, $s1');
  });

  it('decodes MMI0 sub-table (PADDW …)', () => {
    expect(decodeInstruction(mmi(0x08, 0x00, 16, 17, 8), ADDR)).toBe('paddw $t0, $s0, $s1');
    expect(decodeInstruction(mmi(0x08, 0x02, 16, 17, 8), ADDR)).toBe('pcgtw $t0, $s0, $s1');
    expect(decodeInstruction(mmi(0x08, 0x10, 16, 17, 8), ADDR)).toBe('paddsw $t0, $s0, $s1');
  });

  it('decodes MMI1 sub-table (PABSW …)', () => {
    expect(decodeInstruction(mmi(0x28, 0x01, 16, 17, 8), ADDR)).toBe('pabsw $t0, $s1');
    expect(decodeInstruction(mmi(0x28, 0x02, 16, 17, 8), ADDR)).toBe('pceqw $t0, $s0, $s1');
    expect(decodeInstruction(mmi(0x28, 0x1b, 16, 17, 8), ADDR)).toBe('qfsrv $t0, $s0, $s1');
  });

  it('decodes MMI2 sub-table (PSLLVW …)', () => {
    expect(decodeInstruction(mmi(0x09, 0x02, 16, 17, 8), ADDR)).toBe('psllvw $t0, $s1, $s0');
    expect(decodeInstruction(mmi(0x09, 0x12, 16, 17, 8), ADDR)).toBe('pand $t0, $s0, $s1');
    expect(decodeInstruction(mmi(0x09, 0x0d, 16, 17, 0), ADDR)).toBe('pdivw $s0, $s1');
  });

  it('decodes MMI3 sub-table (PSRAVW …)', () => {
    expect(decodeInstruction(mmi(0x29, 0x03, 16, 17, 8), ADDR)).toBe('psravw $t0, $s1, $s0');
    expect(decodeInstruction(mmi(0x29, 0x12, 16, 17, 8), ADDR)).toBe('por $t0, $s0, $s1');
    expect(decodeInstruction(mmi(0x29, 0x08, 0, 0, 0), ADDR)).toBe('pmthi $zero');
  });

  it('decodes PMFHL and the P* shift group', () => {
    expect(decodeInstruction(mmi(0x30, 0x00, 0, 0, 8), ADDR)).toBe('pmfhl.lw $t0');
    // PSLLH & co are not sub-tabled: sa lives in bits 6..10 (the "sub" slot).
    expect(decodeInstruction(mmi(0x34, 5, 0, 8, 9), ADDR)).toBe('psllh $t1, $t0, 5');
    expect(decodeInstruction(mmi(0x3f, 7, 0, 8, 9), ADDR)).toBe('psraw $t1, $t0, 7');
  });

  it('decodes MADD1 / MFLO1 / MULT1 family', () => {
    expect(decodeInstruction(mmi(0x20, 0, 16, 17, 8), ADDR)).toBe('madd1 $t0, $s0, $s1');
    expect(decodeInstruction(mmi(0x12, 0, 0, 0, 8), ADDR)).toBe('mflo1 $t0');
    expect(decodeInstruction(mmi(0x18, 0, 16, 17, 8), ADDR)).toBe('mult1 $t0, $s0, $s1');
  });
});

describe('COP0 / COP1 decoding', () => {
  it('decodes MFC0/MTC0 with register names', () => {
    // mfc0 $t0, Status  (rd=12)
    expect(decodeInstruction(word(0x10, 0x00, 8, 12), ADDR)).toBe('mfc0 $t0, Status');
    // mtc0 $t0, EPC     (rd=14)
    expect(decodeInstruction(word(0x10, 0x04, 8, 14), ADDR)).toBe('mtc0 $t0, EPC');
  });

  it('decodes ERET and WAIT', () => {
    expect(decodeInstruction(0x42000018, ADDR)).toBe('eret');
    expect(decodeInstruction(0x42000020, ADDR)).toBe('wait');
  });

  it('decodes FPU arithmetic with .s/.d suffixes', () => {
    // add.s $f2, $f4, $f6 → op 0x11, fmt=0x10 (S), rt=6, fs=4, fd=2, funct=0x00
    expect(decodeInstruction(word(0x11, 0x10, 6, 4, 2, 0x00), ADDR)).toBe('add.s $f2, $f4, $f6');
    // mul.d $f2, $f4, $f6 → fmt=0x11 (D), funct=0x02
    expect(decodeInstruction(word(0x11, 0x11, 6, 4, 2, 0x02), ADDR)).toBe('mul.d $f2, $f4, $f6');
    // mov.s $f2, $f4 → funct=0x06
    expect(decodeInstruction(word(0x11, 0x10, 0, 4, 2, 0x06), ADDR)).toBe('mov.s $f2, $f4');
    // cvt.d.s $f2, $f4 → source fmt S (0x10), funct=0x21
    expect(decodeInstruction(word(0x11, 0x10, 0, 4, 2, 0x21), ADDR)).toBe('cvt.d.s $f2, $f4');
    // cvt.s.d $f2, $f4 → source fmt D (0x11), funct=0x20
    expect(decodeInstruction(word(0x11, 0x11, 0, 4, 2, 0x20), ADDR)).toBe('cvt.s.d $f2, $f4');
  });

  it('decodes MFC1 and branches', () => {
    // mfc1 $t0, $f4
    expect(decodeInstruction(word(0x11, 0x00, 8, 4), ADDR)).toBe('mfc1 $t0, $f4');
    // bc1t with positive offset: op 0x11, rs=0x08, rt=0x11, imm=2 → +8
    expect(decodeInstruction((word(0x11, 0x08, 0x11) | 0x0002) >>> 0, ADDR)).toBe(`bc1t 0x${(ADDR + 12).toString(16).toUpperCase().padStart(8, '0')}`);
  });
});

describe('disassemble()', () => {
  it('walks little-endian bytes and tracks addresses', () => {
    const bytes = new Uint8Array([
      0x00, 0x00, 0x00, 0x00, // nop @ base
      0x08, 0x00, 0xe0, 0x03, // jr $ra
    ]);
    const lines = disassemble(bytes, 0x00100000, 0, 2);
    expect(lines).toHaveLength(2);
    expect(lines[0].addr).toBe(0x00100000);
    expect(lines[1].addr).toBe(0x00100004);
    expect(lines[0].text).toBe('nop');
    expect(lines[1].text).toBe('jr $ra');
    expect(lines[1].bytes).toBe('08 00 E0 03');
  });

  it('stops at buffer end', () => {
    const bytes = new Uint8Array([0x00, 0x00, 0x00, 0x00]);
    expect(disassemble(bytes, 0x00100000, 0, 10)).toHaveLength(1);
  });
});
