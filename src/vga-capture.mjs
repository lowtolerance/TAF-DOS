// Device boundary for v86 0.5.530. The guest still programs the real emulated
// VGA registers, planes and DAC. No BIOS hooks or DOS-side driver required.
// This module loads only in the opted-in video process, before VM creation.
globalThis.ImageData ??= class {
  constructor(data,width,height) { Object.assign(this,{data,width,height}); }
};

function geometry(w,h,vw,vh) {
  if (![w,h,vw,vh].every(x=>Number.isSafeInteger(x) && x>=0) ||
      w>2048 || h>1536 || Math.max(1,vw)*Math.max(1,vh)>4194304)
    throw Error('Unsupported VGA geometry');
}

function layout(vga) {
  if (vga.svga_enabled) return 'svga';
  if (vga.attribute_mode&64) return vga.sequencer_memory_mode&8 ? 'chain4' : 'mode-x';
  return (vga.planar_mode&96)===32 ? 'cga' : 'planar';
}

// v86's pixel_buffer contains the unpacked pixels before DAC selection.
// Reproduce the attribute controller in a 256-entry lookup, not per pixel.
// Equal DAC colours remain distinct indices across later palette cycles.
function paletteFor(vga,palette) {
  const extended=vga.attribute_mode&128;
  for (let i=0;i<256;i++) {
    let index=i;
    if (!vga.svga_enabled) {
      if (!(vga.attribute_mode&64))
        index=(vga.dac_map[i&vga.color_plane_enable]&63) | ((vga.color_select&12)<<4);
      if (extended) index=(index&207) | ((vga.color_select&3)<<4);
    }
    const rgb=vga.vga256_palette[index];
    palette[3*i]=rgb>>>16;
    palette[3*i+1]=rgb>>>8;
    palette[3*i+2]=rgb;
  }
}

// A VGA layer maps part of the virtual raster into the visible window.
// Use the exact layers at update_buffer time. At the end of this call v86
// latches a *new* start address for the next vertical retrace.
function composite(layers,frame,vga) {
  const {width,height,rgba,indices}=frame;
  const svga=vga.svga_enabled;
  const source=svga ? indices && vga.svga_memory.subarray(vga.svga_offset) : vga.pixel_buffer;
  if (!svga) {
    // VGA describes the whole screen. SVGA may send only a few dirty rows.
    if (layers.length) rgba.fill(0);
    else rgba.fill(Buffer.from([0,0,0,255]));
    indices.fill(0);
  }
  for (const layer of layers) {
    const {image_data:image,buffer_x:bx,buffer_y:by,screen_x:x,screen_y:y}=layer;
    if (!image?.data.length) continue;
    const left=Math.max(0,-x,-bx), top=Math.max(0,-y,-by);
    const right=Math.min(layer.buffer_width,width-x,image.width-bx);
    const bottom=Math.min(layer.buffer_height,height-y,image.height-by);
    if (right<=left) continue;
    for (let j=top;j<bottom;j++) {
      const src=(by+j)*image.width+bx+left, dst=(y+j)*width+x+left;
      rgba.set(image.data.subarray(src*4,(src+right-left)*4),dst*4);
      if (indices) indices.set(source.subarray(src,src+right-left),dst);
    }
  }
  if (indices) {
    if (layers.length) paletteFor(vga,frame.palette);
    else frame.palette.fill(0);
  }
}

function textFrame(width,height) {
  const n=width*height;
  return {mode:'text',width,height,bytes:Buffer.alloc(n,32),flags:Buffer.alloc(n),
    fg:new Uint32Array(n).fill(0xaaaaaa),bg:new Uint32Array(n)};
}

function graphicsFrame(width,height,bpp,layout) {
  const n=width*height;
  return {mode:'graphics',width,height,bpp,layout,rgba:Buffer.alloc(n*4),
    ...(bpp<=8 ? {indices:Buffer.alloc(n),palette:Buffer.alloc(768)} : {})};
}

export function captureVga(vm,includeFont=false,paddedVesa=false) {
  const screen=vm.screen_adapter, vga=vm.v86?.cpu?.devices?.vga;
  if (!screen || vga?.screen!==screen || !vga.pixel_buffer || !vga.vga256_palette ||
      !vga.plane2 || typeof vga.screen_fill_buffer!=='function' ||
      typeof vga.set_size_graphical!=='function')
    throw Error('Unsupported v86 display interface (expected 0.5.530)');

  let frame, baseFont, pageA=0, pageB=0, dirty=true, previous;
  let row=0,col=0,visible=true,start=0,end=0;
  const resize=vga.set_size_graphical;
  vga.set_size_graphical=function(w,h,vw,vh,bpp) {
    geometry(w,h,vw,vh);
    resize.call(this,w,h,vw,vh,bpp);
  };
  const hooks={
    FLAG_BLINKING:1, FLAG_FONT_PAGE_B:2,
    set_size_text(){ frame=null; dirty=true; },
    set_size_graphical(){ previous=null; },
    set_mode(){ frame=null; dirty=true; previous=null; },
    update_buffer(layers) {
      if (frame?.mode==='graphics') composite(layers,frame,vga);
    },
    clear_screen(){ dirty=true; },
    put_char(y,x,c,flags,bg,fg) {
      if (frame?.mode!=='text' || x<0 || x>=frame.width || y<0 || y>=frame.height) return;
      const i=y*frame.width+x;
      frame.bytes[i]=c; frame.flags[i]=flags; frame.fg[i]=fg; frame.bg[i]=bg;
      dirty=true;
    },
    update_cursor(y,x){ row=y; col=x; dirty=true; },
    update_cursor_scanline(a,b,show){ start=a; end=b; visible=show; dirty=true; },
    set_font_bitmap(){ dirty=true; },
    set_font_page(a,b){ pageA=a; pageB=b; dirty=true; },
  };
  const saved=new Map(Object.keys(hooks).map(key=>[key,Object.getOwnPropertyDescriptor(screen,key)]));
  Object.assign(screen,hooks);

  function text() {
    const width=Math.min(160,vga.max_cols), height=Math.min(60,vga.max_rows);
    if (width<1 || height<1) return null;
    if (frame?.mode!=='text' || frame.width!==width || frame.height!==height) {
      frame=textFrame(width,height);
      vga.set_font_page(); // Includes a redraw of the visible page.
      vga.update_cursor_scanline();
      vga.update_cursor();
      previous=null;
    }
    if (!dirty) return null;
    frame.cursor={row,col,start,end,visible:visible && row<height && col<width};
    // Export only selected 8 KiB font banks, never the rest of the VM.
    const page=n=>Buffer.from(vga.plane2.buffer,vga.plane2.byteOffset+n*8192,8192);
    const a=page(pageA), b=page(pageB);
    frame.font=!includeFont && baseFont.equals(a) && pageA===pageB ? null : {
      height:(vga.max_scan_line&31)+1,
      width:vga.clocking_mode&8 ? 16 : vga.clocking_mode&1 ? 8 : 9,
      lineGraphics:!!(vga.attribute_mode&4),
      a:Buffer.from(a),b:pageA===pageB?null:Buffer.from(b)
    };
    dirty=false;
    return frame;
  }

  function graphics() {
    const {screen_width:w,screen_height:h,screen_bpp:bpp}=vga;
    if (!vga.image_data || !w || !h) return null;
    geometry(w,h,vga.virtual_width,vga.virtual_height);
    if (vga.svga_enabled) {
      // Registers can change one at a time while the guest switches modes.
      if (w!==vga.svga_width || h!==vga.svga_height || bpp!==vga.svga_bpp ||
          ![8,15,16,24,32].includes(bpp) ||
          (vga.svga_offset+w*h)*Math.ceil(bpp/8)>vga.vga_memory_size) return null;
    }
    const kind=layout(vga);
    if (frame?.mode!=='graphics' || frame.width!==w || frame.height!==h ||
        frame.layout!==kind || frame.bpp!==bpp) {
      frame=graphicsFrame(w,h,bpp,kind);
      previous=null;
    }
    if (!previous) vga.complete_redraw();
    vga.screen_fill_buffer();
    const {rgba,indices,palette}=frame;
    if(paddedVesa && kind==="svga" && w===640 && h===480 && bpp===8) {
      const offset=vga.svga_offset,ram=vga.svga_memory;
      if(offset<0 || offset+479*1024+640>ram.length)return null;
      paletteFor(vga,palette);
      for(let y=0;y<h;y++){
        const start=offset+y*1024;
        indices.set(ram.subarray(start,start+w),y*w);
      }
      for(let i=0;i<indices.length;i++){
        const p=indices[i]*3;
        rgba[4*i]=palette[p];rgba[4*i+1]=palette[p+1];rgba[4*i+2]=palette[p+2];rgba[4*i+3]=255;
      }
    }
    if (indices) {
      if (previous?.indices.equals(indices) && previous.palette.equals(palette)) return null;
      previous={indices:Buffer.from(indices),palette:Buffer.from(palette)};
    } else {
      if (previous?.rgba.equals(rgba)) return null;
      previous={rgba:Buffer.from(rgba)};
    }
    return frame;
  }

  return {
    // The live font on restore could be a custom glyph set or graphics data.
    // Only compare against the original BIOS font from this guest's boot.
    start(original) {
      baseFont=Buffer.from(original ?? vga.plane2.subarray(0,8192));
      return baseFont;
    },
    current() { return frame; },
    // Frame storage is borrowed until the next capture or VM instruction.
    // The worker serializes it synchronously and allows one outstanding frame.
    read() { return vga.graphical_mode ? graphics() : text(); },
    dispose() {
      vga.set_size_graphical=resize;
      for (const [key,descriptor] of saved) {
        if (descriptor) Object.defineProperty(screen,key,descriptor);
        else delete screen[key];
      }
      previous=frame=baseFont=null;
    },
  };
}
