// v86 0.5.530. Usurper compacts its overlay buffer with STD; REP MOVSW.
// A backward word copy toward higher addresses is memmove, even when
// ranges overlap. Limit this shortcut to segment-relative moves of ordinary RAM.
export function accelerateOverlayMoves(cpu) {
  const jit=cpu.jit_imports;
  const original=jit?.movsw_rep;
  if (typeof original!=='function' || original.length!==2 ||
      typeof cpu.jit_dirty_cache!=='function') return;
  jit.movsw_rep=function(wide,segment) {
    const r=cpu.reg32, n=r[1]&65535, size=2*n;
    const ip=cpu.instruction_pointer[0];
    const src=cpu.segment_offsets[3], dest=cpu.segment_offsets[0];
    if (wide===0 && segment===3 && n>=512 && size<65536 &&
        (r[6]&65535)===size-2 && (r[7]&65535)===size-2 &&
        !cpu.protected_mode[0] && !(cpu.cr[0]&0x80000001) &&
        src>=0x10000 && dest>src && dest+size<=0xa0000 &&
        ip>=2 && ip<src && cpu.mem8[ip-2]===0xf3 && cpu.mem8[ip-1]===0xa5 &&
        (cpu.get_eflags()&0x500)===0x400) {
      // Invalidate translated code before moving the overlay. The original
      // helper leaves IP, flags, instruction count and upper halves alone.
      cpu.jit_dirty_cache(dest,dest+size);
      cpu.mem8.copyWithin(dest,src,src+size);
      r[1]&=~65535;
      r[6]=(r[6]&~65535)|65534;
      r[7]=(r[7]&~65535)|65534;
      return;
    }
    return original(wide,segment);
  };
}
