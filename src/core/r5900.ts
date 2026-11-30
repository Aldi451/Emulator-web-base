/**
 * r5900.ts — Emotion Engine (R5900) disassembler.
 *
 * Covers the base MIPS IV integer set, 64-bit EE extensions, the EE MMI
 * (integer SIMD) opcode space at primary opcode 0x1C with sub-tables selected
 * by bits 10..6, COP0 (SCU), COP1 (FPU, single/double), and EE COP2 (VU)
 * moves at a best-effort level. Encoding tables were derived from the MIPS
 * Architecture Reference Manual and cross-checked against Play!'s reflection
 * tables (see docs/STUDY.md §7). Unknown encodings decode as `.word 0x…`.
 */

export interface DisasmLine {
  /** Virtual address of this instruction. */
  addr: number;
  /** Raw 32-bit word, little-endian. */
  word: number;
  /** Four bytes, most-significant last (as stored). */
  bytes: string;
  /** Decoded mnemonic + operands. */
  text: string;
}

const GPR = [
  '$zero', '$at', '$v0', '$v1', '$a0', '$a1', '$a2', '$a3',
  '$t0', '$t1', '$t2', '$t3', '$t4', '$t5', '$t6', '$t7',
  '$s0', '$s1', '$s2', '$s3', '$s4', '$s5', '$s6', '$s7',
  '$t8', '$t9', '$k0', '$k1', '$gp', '$sp', '$fp', '$ra',
];
const CP0 = [
  'Index', 'Random', 'EntryLo0', 'EntryLo1', 'Context', 'PageMask', 'Wired', 'Reserved7',
  'BadVAddr', 'Count', 'EntryHi', 'Compare', 'Status', 'Cause', 'EPC', 'PRevID',
  'Config', 'LLAddr', 'WatchLo', 'WatchHi', 'XContext', 'Reserved21', 'Reserved22', 'Debug',
  'Reserved24', 'Performance0', 'Performance1', 'ECC', 'CacheErr', 'TagLo', 'TagHi', 'ErrCtl',
];
const FMT_NAME: Record<number, string> = { 0x10: 's', 0x11: 'd', 0x14: 'w', 0x15: 'l' };

function hex(value: number, pad: number): string {
  return '0x' + (value >>> 0).toString(16).toUpperCase().padStart(pad, '0');
}
const r = (i: number) => GPR[i & 31];
const f = (i: number) => '$f' + (i & 31);
const cp0 = (i: number) => CP0[i & 31];
const sign16 = (w: number) => (w & 0x8000 ? (w | ~0xffff) : w & 0xffff);
const branchTarget = (addr: number, w: number) => (addr + 4 + (sign16(w) << 2)) >>> 0;
const jumpTarget = (addr: number, w: number) => ((((addr + 4) >>> 28) << 28) | ((w & 0x03ffffff) << 2)) >>> 0;

function fmtImm(w: number): string {
  const v = sign16(w);
  return (v < 0 ? '-0x' + (-v).toString(16).toUpperCase() : '0x' + v.toString(16).toUpperCase());
}
function fmtUnsigned(w: number): string {
  return '0x' + (w & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

function decodeSpecial(w: number, _addr: number): string {
  const rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31, sa = (w >>> 6) & 31, funct = w & 63;
  const RdRsRt = `${r(rd)}, ${r(rs)}, ${r(rt)}`;
  switch (funct) {
    case 0x00: return sa ? `sll ${r(rd)}, ${r(rt)}, ${sa}` : `nop`;
    case 0x02: return `srl ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x03: return `sra ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x04: return `sllv ${r(rd)}, ${r(rt)}, ${r(rs)}`;
    case 0x06: return `srlv ${r(rd)}, ${r(rt)}, ${r(rs)}`;
    case 0x07: return `srav ${r(rd)}, ${r(rt)}, ${r(rs)}`;
    case 0x08: return `jr ${r(rs)}`;
    case 0x09: return `jalr ${r(rd)}, ${r(rs)}`;
    case 0x0c: return `syscall 0x${((w >>> 6) & 0xfffff).toString(16)}`;
    case 0x0d: return `break 0x${((w >>> 6) & 0xfffff).toString(16)}`;
    case 0x0f: return 'sync';
    case 0x10: return `mfhi ${r(rd)}`;
    case 0x11: return `mthi ${r(rs)}`;
    case 0x12: return `mflo ${r(rd)}`;
    case 0x13: return `mtlo ${r(rs)}`;
    case 0x14: return `dsllv ${r(rd)}, ${r(rt)}, ${r(rs)}`;
    case 0x16: return `dsrlv ${r(rd)}, ${r(rt)}, ${r(rs)}`;
    case 0x17: return `dsrav ${r(rd)}, ${r(rt)}, ${r(rs)}`;
    case 0x18: return `mult ${r(rs)}, ${r(rt)}`;
    case 0x19: return `multu ${r(rs)}, ${r(rt)}`;
    case 0x1a: return `div ${r(rs)}, ${r(rt)}`;
    case 0x1b: return `divu ${r(rs)}, ${r(rt)}`;
    case 0x1c: return `dmult ${r(rs)}, ${r(rt)}`;
    case 0x1d: return `dmultu ${r(rs)}, ${r(rt)}`;
    case 0x1e: return `ddiv ${r(rs)}, ${r(rt)}`;
    case 0x1f: return `ddivu ${r(rs)}, ${r(rt)}`;
    case 0x20: return `add ${RdRsRt}`;
    case 0x21: return `addu ${RdRsRt}`;
    case 0x22: return `sub ${RdRsRt}`;
    case 0x23: return `subu ${RdRsRt}`;
    case 0x24: return `and ${RdRsRt}`;
    case 0x25: return `or ${RdRsRt}`;
    case 0x26: return `xor ${RdRsRt}`;
    case 0x27: return `nor ${RdRsRt}`;
    case 0x28: return `mfsa ${r(rd)}`;   // EE-specific
    case 0x29: return `mtsa ${r(rs)}`;   // EE-specific
    case 0x2a: return `slt ${RdRsRt}`;
    case 0x2b: return `sltu ${RdRsRt}`;
    case 0x2c: return `dadd ${RdRsRt}`;
    case 0x2d: return `daddu ${RdRsRt}`;
    case 0x2e: return `dsub ${RdRsRt}`;
    case 0x2f: return `dsubu ${RdRsRt}`;
    case 0x34: return `teq ${r(rs)}, ${r(rt)}`;
    case 0x38: return `dsll ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3a: return `dsrl ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3b: return `dsra ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3c: return `dsll32 ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3e: return `dsrl32 ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3f: return `dsra32 ${r(rd)}, ${r(rt)}, ${sa}`;
    default: return `.special ${funct.toString(16)}`;
  }
}

const REGIMM: Record<number, { m: string; branch: boolean }> = {
  0x00: { m: 'bltz', branch: true }, 0x01: { m: 'bgez', branch: true },
  0x02: { m: 'bltzl', branch: true }, 0x03: { m: 'bgezl', branch: true },
  0x0c: { m: 'teqi', branch: false },
  0x10: { m: 'bltzal', branch: true }, 0x11: { m: 'bgezal', branch: true },
  0x12: { m: 'bltzall', branch: true }, 0x13: { m: 'bgezall', branch: true },
  0x18: { m: 'mtsab', branch: false }, 0x19: { m: 'mtsah', branch: false }, // EE
};

const MMI0: Record<number, string> = {
  0x00: 'paddw', 0x01: 'psubw', 0x02: 'pcgtw', 0x03: 'pmaxw',
  0x04: 'paddh', 0x05: 'psubh', 0x06: 'pcgth', 0x07: 'pmaxh',
  0x08: 'paddb', 0x09: 'psubb', 0x0a: 'pcgtb',
  0x10: 'paddsw', 0x11: 'psubsw', 0x12: 'pextlw', 0x13: 'ppacw',
  0x14: 'paddsh', 0x15: 'psubsh', 0x16: 'pextlh', 0x17: 'ppach',
};
const MMI1: Record<number, { m: string; two?: boolean }> = {
  0x01: { m: 'pabsw', two: true }, 0x02: { m: 'pceqw' }, 0x03: { m: 'pminw' },
  0x05: { m: 'pabsh', two: true }, 0x06: { m: 'pceqh' }, 0x07: { m: 'pminh' },
  0x0a: { m: 'pceqb' },
  0x10: { m: 'padduw' }, 0x11: { m: 'psubuw' },
  0x12: { m: 'pextuw' },
  0x14: { m: 'padduh' }, 0x15: { m: 'psubuh' }, 0x16: { m: 'pextuh' },
  0x18: { m: 'paddub' }, 0x19: { m: 'psubub' }, 0x1a: { m: 'pextub' },
  0x1b: { m: 'qfsrv' },
};
const MMI2: Record<number, { m: string; kind: '3' | '3r' | '2' | 'rd' | 'div' }> = {
  0x02: { m: 'psllvw', kind: '3r' }, 0x03: { m: 'psrlvw', kind: '3r' },
  0x08: { m: 'pmfhi', kind: 'rd' }, 0x09: { m: 'pmflo', kind: 'rd' },
  0x0a: { m: 'pinth', kind: '3' },
  0x0c: { m: 'pmultw', kind: '3' }, 0x0d: { m: 'pdivw', kind: 'div' },
  0x0e: { m: 'pcpyld', kind: '3' },
  0x10: { m: 'pmaddh', kind: '3' }, 0x11: { m: 'phmadh', kind: '3' },
  0x12: { m: 'pand', kind: '3' }, 0x13: { m: 'pxor', kind: '3' },
  0x15: { m: 'phmsbh', kind: '3' },
  0x1a: { m: 'pexeh', kind: '2' }, 0x1b: { m: 'prevh', kind: '2' },
  0x1c: { m: 'pmulth', kind: '3' }, 0x1d: { m: 'pdivbw', kind: 'div' },
  0x1e: { m: 'pexew', kind: '2' }, 0x1f: { m: 'prot3w', kind: '2' },
};
const MMI3: Record<number, { m: string; kind: '3' | '3r' | '2' | 'rs' }> = {
  0x03: { m: 'psravw', kind: '3r' },
  0x08: { m: 'pmthi', kind: 'rs' }, 0x09: { m: 'pmtlo', kind: 'rs' },
  0x0a: { m: 'pinteh', kind: '3' },
  0x0c: { m: 'pmultuw', kind: '3' },
  0x0e: { m: 'pcpyud', kind: '3' },
  0x12: { m: 'por', kind: '3' }, 0x13: { m: 'pnor', kind: '3' },
  0x1a: { m: 'pexch', kind: '2' }, 0x1b: { m: 'pcpyh', kind: '2' },
  0x1e: { m: 'pexcw', kind: '2' },
};
const PMFHL: Record<number, string> = { 0x00: 'pmfhl.lw', 0x01: 'pmfhl.uw', 0x03: 'pmfhl.lh', 0x04: 'pmfhl.sh' };

function decodeMmi(w: number): string {
  const funct6 = w & 0x3f;
  const sub = (w >>> 6) & 0x1f;
  const rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31, sa = (w >>> 6) & 31;
  const RdRsRt = `${r(rd)}, ${r(rs)}, ${r(rt)}`;
  switch (funct6) {
    case 0x00: return `madd ${RdRsRt}`;
    case 0x01: return `maddu ${RdRsRt}`;
    case 0x04: return `plzcw ${r(rd)}, ${r(rs)}`; // EE-specific
    case 0x08: { const m = MMI0[sub]; return m ? `${m} ${RdRsRt}` : `.mmi0_${sub.toString(16)}`; }
    case 0x09: {
      const e = MMI2[sub];
      if (!e) return `.mmi2_${sub.toString(16)}`;
      switch (e.kind) {
        case 'rd': return `${e.m} ${r(rd)}`;
        case 'div': return `${e.m} ${r(rs)}, ${r(rt)}`;
        case '2': return `${e.m} ${r(rd)}, ${r(rt)}`;
        case '3r': return `${e.m} ${r(rd)}, ${r(rt)}, ${r(rs)}`; // ReflOpRdRtRs
        default: return `${e.m} ${RdRsRt}`;
      }
    }
    case 0x10: return `mfhi1 ${r(rd)}`;
    case 0x11: return `mthi1 ${r(rs)}`;
    case 0x12: return `mflo1 ${r(rd)}`;
    case 0x13: return `mtlo1 ${r(rs)}`;
    case 0x18: return `mult1 ${RdRsRt}`;
    case 0x19: return `multu1 ${RdRsRt}`;
    case 0x1a: return `div1 ${r(rs)}, ${r(rt)}`;
    case 0x1b: return `divu1 ${r(rs)}, ${r(rt)}`;
    case 0x20: return `madd1 ${RdRsRt}`;
    case 0x21: return `maddu1 ${RdRsRt}`;
    case 0x28: {
      const e = MMI1[sub];
      if (!e) return `.mmi1_${sub.toString(16)}`;
      // PABSW/PABSH take rd, rt.
      if (e.two) return `${e.m} ${r(rd)}, ${r(rt)}`;
      return `${e.m} ${RdRsRt}`;
    }
    case 0x29: {
      const e = MMI3[sub];
      if (!e) return `.mmi3_${sub.toString(16)}`;
      switch (e.kind) {
        case 'rs': return `${e.m} ${r(rs)}`;
        case '2': return `${e.m} ${r(rd)}, ${r(rt)}`;
        case '3r': return `${e.m} ${r(rd)}, ${r(rt)}, ${r(rs)}`; // ReflOpRdRtRs
        default: return `${e.m} ${RdRsRt}`;
      }
    }
    case 0x30: { const m = PMFHL[sub]; return m ? `${m} ${r(rd)}` : `.pmfhl_${sub.toString(16)}`; }
    case 0x34: return `psllh ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x36: return `psrlh ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x37: return `psrah ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3c: return `psllw ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3e: return `psrlw ${r(rd)}, ${r(rt)}, ${sa}`;
    case 0x3f: return `psraw ${r(rd)}, ${r(rt)}, ${sa}`;
    default: return `.mmi ${funct6.toString(16)}`;
  }
}

function decodeCop0(w: number, addr: number): string {
  const rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31;
  const sel = w & 7;
  const suffix = sel ? `, ${sel}` : '';
  if (rs === 0x00) return `mfc0 ${r(rt)}, ${cp0(rd)}${suffix}`;
  if (rs === 0x01) return `dmfc0 ${r(rt)}, ${cp0(rd)}${suffix}`;
  if (rs === 0x02) return `cfc0 ${r(rt)}, ${cp0(rd)}${suffix}`;
  if (rs === 0x04) return `mtc0 ${r(rt)}, ${cp0(rd)}${suffix}`;
  if (rs === 0x05) return `dmtc0 ${r(rt)}, ${cp0(rd)}${suffix}`;
  if (rs === 0x06) return `ctc0 ${r(rt)}, ${cp0(rd)}${suffix}`;
  if (rs === 0x08) {
    const target = '0x' + branchTarget(addr, w).toString(16).toUpperCase().padStart(8, '0');
    switch (rt) {
      case 0x10: return `bc0f ${target}`;
      case 0x11: return `bc0t ${target}`;
      case 0x14: return `bc0fl ${target}`;
      case 0x15: return `bc0tl ${target}`;
      default: return `.bc0 ${rt.toString(16)}`;
    }
  }
  if (rs === 0x10) {
    switch (w & 0x3f) {
      case 0x01: return 'tlbr';
      case 0x02: return 'tlbwi';
      case 0x06: return 'tlbwr';
      case 0x08: return 'tlbp';
      case 0x18: return 'eret';
      case 0x20: return 'wait';
      default: return `.cop0_${(w & 0x3f).toString(16)}`;
    }
  }
  return `.cop0 rs=${rs.toString(16)}`;
}

function decodeCop1(w: number, addr: number): string {
  const rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, fs = (w >>> 11) & 31, fd = (w >>> 6) & 31, funct = w & 0x3f;
  const sel = w & 7;
  if (rs === 0x00) return `mfc1 ${r(rt)}, ${f(fs)}`;
  if (rs === 0x01) return `dmfc1 ${r(rt)}, ${f(fs)}`;
  if (rs === 0x02) return `cfc1 ${r(rt)}, ${f(fs)}${sel ? ', ' + sel : ''}`;
  if (rs === 0x04) return `mtc1 ${r(rt)}, ${f(fs)}`;
  if (rs === 0x05) return `dmtc1 ${r(rt)}, ${f(fs)}`;
  if (rs === 0x06) return `ctc1 ${r(rt)}, ${f(fs)}${sel ? ', ' + sel : ''}`;
  if (rs === 0x08) {
    const target = hex(branchTarget(addr, w), 8);
    switch (rt) {
      case 0x10: return `bc1f ${target}`;
      case 0x11: return `bc1t ${target}`;
      case 0x14: return `bc1fl ${target}`;
      case 0x15: return `bc1tl ${target}`;
      default: return `.bc1 ${rt.toString(16)}`;
    }
  }
  const fmt = FMT_NAME[rs];
  if (!fmt) return `.cop1 ${rs.toString(16)}`;
  const isCvtTo = fmt === 'w' || fmt === 'l';
  switch (funct) {
    case 0x00: return `add.${fmt} ${f(fd)}, ${f(fs)}, ${f(rt)}`;
    case 0x01: return `sub.${fmt} ${f(fd)}, ${f(fs)}, ${f(rt)}`;
    case 0x02: return `mul.${fmt} ${f(fd)}, ${f(fs)}, ${f(rt)}`;
    case 0x03: return `div.${fmt} ${f(fd)}, ${f(fs)}, ${f(rt)}`;
    case 0x04: return `sqrt.${fmt} ${f(fd)}, ${f(fs)}`;
    case 0x05: return `abs.${fmt} ${f(fd)}, ${f(fs)}`;
    case 0x06: return `mov.${fmt} ${f(fd)}, ${f(fs)}`;
    case 0x07: return `neg.${fmt} ${f(fd)}, ${f(fs)}`;
    case 0x20: return `cvt.s.${fmtTo(rs)} ${f(fd)}, ${f(fs)}`;
    case 0x21: return `cvt.d.${fmtTo(rs)} ${f(fd)}, ${f(fs)}`;
    case 0x24: return `cvt.w.${fmtTo(rs)} ${f(fd)}, ${f(fs)}`;
    case 0x25: return `cvt.l.${fmtTo(rs)} ${f(fd)}, ${f(fs)}`;
    case 0x30: return `c.f.${fmt} ${f(fs)}, ${f(rt)}`;
    case 0x32: return `c.eq.${fmt} ${f(fs)}, ${f(rt)}`;
    case 0x33: return `c.ueq.${fmt} ${f(fs)}, ${f(rt)}`;
    case 0x34: return `c.olt.${fmt} ${f(fs)}, ${f(rt)}`;
    case 0x35: return `c.ult.${fmt} ${f(fs)}, ${f(rt)}`;
    case 0x36: return `c.ole.${fmt} ${f(fs)}, ${f(rt)}`;
    case 0x37: return `c.ule.${fmt} ${f(fs)}, ${f(rt)}`;
    default:
      if (isCvtTo) return `.cvt_${funct.toString(16)}.${fmt} ${f(fd)}, ${f(fs)}`;
      return `.cop1 ${funct.toString(16)}.${fmt} ${f(fd)}, ${f(fs)}, ${f(rt)}`;
  }
}
function fmtTo(rs: number): string {
  // The source fmt of a CVT is encoded in the fmt field; map to its letter.
  return FMT_NAME[rs] ?? '?';
}

const COP2_MOVES: Record<number, string> = {
  0x00: 'qmfc2', 0x01: 'dmfc2', 0x02: 'cfc2',
  0x04: 'qmtc2', 0x05: 'dmtc2', 0x06: 'ctc2',
};

export function decodeInstruction(word: number, addr = 0): string {
  const op = word >>> 26;
  const rs = (word >>> 21) & 31, rt = (word >>> 16) & 31, rd = (word >>> 11) & 31;
  const off = fmtImm(word);
  const offU = fmtUnsigned(word);
  const mem = `${off}(${r(rs)})`;
  const branch = (mnemonic: string) => `${mnemonic} ${r(rs)}, ${hex(branchTarget(addr, word), 8)}`;
  const branchRsRt = (mnemonic: string) => `${mnemonic} ${r(rs)}, ${r(rt)}, ${hex(branchTarget(addr, word), 8)}`;

  switch (op) {
    case 0x00: return decodeSpecial(word, addr);
    case 0x01: {
      const e = REGIMM[rt];
      if (!e) return `.regimm ${rt.toString(16)}`;
      return e.branch ? branch(e.m) : `${e.m} ${r(rs)}, ${off}`;
    }
    case 0x02: return `j ${hex(jumpTarget(addr, word), 8)}`;
    case 0x03: return `jal ${hex(jumpTarget(addr, word), 8)}`;
    case 0x04: return branchRsRt('beq');
    case 0x05: return branchRsRt('bne');
    case 0x06: return branch('blez');
    case 0x07: return branch('bgtz');
    case 0x08: return `addi ${r(rt)}, ${r(rs)}, ${off}`;
    case 0x09: return `addiu ${r(rt)}, ${r(rs)}, ${off}`;
    case 0x0a: return `slti ${r(rt)}, ${r(rs)}, ${off}`;
    case 0x0b: return `sltiu ${r(rt)}, ${r(rs)}, ${off}`;
    case 0x0c: return `andi ${r(rt)}, ${r(rs)}, ${offU}`;
    case 0x0d: return `ori ${r(rt)}, ${r(rs)}, ${offU}`;
    case 0x0e: return `xori ${r(rt)}, ${r(rs)}, ${offU}`;
    case 0x0f: return `lui ${r(rt)}, ${offU}`;
    case 0x10: return decodeCop0(word, addr);
    case 0x11: return decodeCop1(word, addr);
    case 0x12: {
      const m = COP2_MOVES[rs];
      if (m) return `${m} ${r(rt)}, ${r(rd)}`;
      return `.cop2 rs=${rs.toString(16)}`;
    }
    case 0x13: return `.cop1x`;
    case 0x14: return branchRsRt('beql');
    case 0x15: return branchRsRt('bnel');
    case 0x16: return branch('blezl');
    case 0x17: return branch('bgtzl');
    case 0x18: return `daddi ${r(rt)}, ${r(rs)}, ${off}`;
    case 0x19: return `daddiu ${r(rt)}, ${r(rs)}, ${off}`;
    case 0x1a: return `ldl ${r(rt)}, ${mem}`;
    case 0x1b: return `ldr ${r(rt)}, ${mem}`;
    case 0x1c: return decodeMmi(word);
    case 0x1e: return `lq ${r(rt)}, ${mem}`;   // EE 128-bit load
    case 0x1f: return `sq ${r(rt)}, ${mem}`;   // EE 128-bit store
    case 0x20: return `lb ${r(rt)}, ${mem}`;
    case 0x21: return `lh ${r(rt)}, ${mem}`;
    case 0x22: return `lwl ${r(rt)}, ${mem}`;
    case 0x23: return `lw ${r(rt)}, ${mem}`;
    case 0x24: return `lbu ${r(rt)}, ${mem}`;
    case 0x25: return `lhu ${r(rt)}, ${mem}`;
    case 0x26: return `lwr ${r(rt)}, ${mem}`;
    case 0x27: return `lwu ${r(rt)}, ${mem}`;
    case 0x28: return `sb ${r(rt)}, ${mem}`;
    case 0x29: return `sh ${r(rt)}, ${mem}`;
    case 0x2a: return `swl ${r(rt)}, ${mem}`;
    case 0x2b: return `sw ${r(rt)}, ${mem}`;
    case 0x2c: return `sdl ${r(rt)}, ${mem}`;
    case 0x2d: return `sdr ${r(rt)}, ${mem}`;
    case 0x2e: return `swr ${r(rt)}, ${mem}`;
    case 0x2f: return `cache ${(rt >>> 2) & 7}, ${(rt & 3)}, ${mem}`;
    case 0x30: return `ll ${r(rt)}, ${mem}`;
    case 0x31: return `lwc1 ${f(rt)}, ${mem}`;
    case 0x32: return `lwc2 ${f(rt)}, ${mem}`;
    case 0x33: return `pref 0x${((rt >>> 2) & 0xf)}, ${mem}`;
    case 0x34: return `lld ${r(rt)}, ${mem}`;
    case 0x36: return `ldc2 ${f(rt)}, ${mem}`;
    case 0x37: return `ld ${r(rt)}, ${mem}`;
    case 0x38: return `sc ${r(rt)}, ${mem}`;
    case 0x39: return `swc1 ${f(rt)}, ${mem}`;
    case 0x3a: return `swc2 ${f(rt)}, ${mem}`;
    case 0x3c: return `scd ${r(rt)}, ${mem}`;
    case 0x3d: return `sdc1 ${f(rt)}, ${mem}`;
    case 0x3e: return `sdc2 ${f(rt)}, ${mem}`;
    case 0x3f: return `sd ${r(rt)}, ${mem}`;
    default: return `.word ${hex(word, 8)}`;
  }
}

/** Disassemble `count` words starting at `offset` (byte offset) in `bytes`. */
export function disassemble(bytes: Uint8Array, baseAddr: number, offset: number, count: number): DisasmLine[] {
  const lines: DisasmLine[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i++) {
    const at = offset + i * 4;
    if (at + 4 > bytes.length) break;
    // PS2 code is little-endian; base MIPS would be configurable — kept LE per ELF data encoding.
    const word = view.getUint32(at, true);
    const addr = (baseAddr + at) >>> 0;
    const hexBytes = [bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    lines.push({ addr, word, bytes: hexBytes, text: decodeInstruction(word, addr) });
  }
  return lines;
}
