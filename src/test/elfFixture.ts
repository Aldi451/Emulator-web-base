/**
 * Synthetic ELF32 fixture exercising header, program headers, sections,
 * string table and symbol table parsing. Layout:
 *
 *   0x000 e_ident + header (52 B)
 *   0x034 program header  (32 B)
 *   0x080 .text           (64 B, known EE opcodes)
 *   0x0c0 .shstrtab       (33 B)
 *   0x100 .symtab         (32 B = zero entry + "main")
 *   0x120 .strtab         (6 B)
 *   0x200 section headers (5 × 40 B)
 */

export function makeMinimalElf(): Uint8Array {
  const image = new Uint8Array(0x200 + 5 * 40);
  const view = new DataView(image.buffer);

  // e_ident
  image.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0], 0); // magic, ELFCLASS32, ELFDATA2LSB, EV_CURRENT, ELFOSABI_SYSV
  view.setUint16(16, 2, true);      // ET_EXEC
  view.setUint16(18, 8, true);      // EM_MIPS
  view.setUint32(20, 1, true);      // EV_CURRENT
  view.setUint32(24, 0x00100000, true); // e_entry
  view.setUint32(28, 52, true);     // e_phoff
  view.setUint32(32, 0x200, true);  // e_shoff
  view.setUint32(36, 0x20924051, true); // e_flags (EF_MIPS_ARCH_3 family — typical PS2 homebrew)
  view.setUint16(40, 52, true);     // e_ehsize
  view.setUint16(42, 32, true);     // e_phentsize
  view.setUint16(44, 1, true);      // e_phnum
  view.setUint16(46, 40, true);     // e_shentsize
  view.setUint16(48, 5, true);      // e_shnum
  view.setUint16(50, 2, true);      // e_shstrndx

  // Program header: PT_LOAD R-X
  view.setUint32(52 + 0, 1, true);          // PT_LOAD
  view.setUint32(52 + 4, 0x80, true);       // p_offset
  view.setUint32(52 + 8, 0x00100000, true); // p_vaddr
  view.setUint32(52 + 12, 0x00100000, true);// p_paddr
  view.setUint32(52 + 16, 64, true);        // p_filesz
  view.setUint32(52 + 20, 64, true);        // p_memsz
  view.setUint32(52 + 24, 5, true);         // PF_R | PF_X
  view.setUint32(52 + 28, 16, true);        // p_align

  // .text — a handful of recognizable EE words (little-endian)
  const code = [
    0x00000000, // nop
    0x03e00008, // jr $ra
    0x00000021 & 0xffffffff, // placeholder, replaced below
    0x24080001, // addiu $t0, $zero, 1
  ];
  code.length = 64 / 4;
  code.fill(0, 3);
  for (let i = 0; i < code.length; i++) view.setUint32(0x80 + i * 4, code[i] >>> 0, true);

  // .shstrtab
  const shstr = '\0.text\0.shstrtab\0.symtab\0.strtab\0';
  new TextEncoder().encodeInto(shstr, image.subarray(0xc0));

  // .symtab — entry 0 is reserved (zero); entry 1 = main
  view.setUint32(0x100 + 16 + 0, 1, true);        // st_name → "main" (strtab + 1)
  view.setUint32(0x100 + 16 + 4, 0x00100000, true);
  view.setUint32(0x100 + 16 + 8, 32, true);       // st_size
  view.setUint8(0x100 + 16 + 12, 0x12);           // STB_GLOBAL | STT_FUNC
  view.setUint8(0x100 + 16 + 13, 0);              // st_other
  view.setUint16(0x100 + 16 + 14, 1, true);       // st_shndx → .text

  // .strtab
  new TextEncoder().encodeInto('\0main\0', image.subarray(0x120));

  // Section headers
  const sh = (index: number, name: number, type: number, flags: number, addr: number, offset: number, size: number, link: number, info: number, align: number, entsize: number) => {
    const base = 0x200 + index * 40;
    view.setUint32(base + 0, name, true);
    view.setUint32(base + 4, type, true);
    view.setUint32(base + 8, flags, true);
    view.setUint32(base + 12, addr, true);
    view.setUint32(base + 16, offset, true);
    view.setUint32(base + 20, size, true);
    view.setUint32(base + 24, link, true);
    view.setUint32(base + 28, info, true);
    view.setUint32(base + 32, align, true);
    view.setUint32(base + 36, entsize, true);
  };
  sh(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);                              // NULL
  sh(1, 1, 1, 0x6, 0x00100000, 0x80, 64, 0, 0, 4, 0);               // .text PROGBITS AX
  sh(2, 7, 3, 0, 0, 0xc0, shstr.length, 0, 0, 1, 0);                // .shstrtab
  sh(3, 17, 2, 0, 0, 0x100, 32, 4, 1, 4, 16);                       // .symtab → link .strtab
  sh(4, 25, 3, 0, 0, 0x120, 6, 0, 0, 1, 0);                         // .strtab

  return image;
}
