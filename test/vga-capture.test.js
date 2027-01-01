import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { V86 } from 'v86';
import { captureVga } from '../src/vga-capture.mjs';

// Device-level tests use the installed v86 WASM and VGA implementation.
// No guest instructions run here. FreeDOS guest probes live in video.test.js.
async function device(t,padded=false) {
  const vm=new V86({
    wasm_path:fileURLToPath(new URL('v86.wasm',import.meta.resolve('v86'))),
    memory_size:8*1024**2, vga_memory_size:8*1024**2, autostart:false,
    disable_jit:true,disable_keyboard:true,disable_mouse:true,disable_speaker:true,
    net_device:{type:'none'},acpi:false,
  });
  await new Promise(resolve=>vm.add_listener('emulator-loaded',resolve));
  const vga=vm.v86.cpu.devices.vga;
  const capture=captureVga(vm,false,padded);
  t.after(async()=>{ capture.dispose(); await vm.destroy(); });
  capture.start();
  for (let i=0;i<256;i++) vga.vga256_palette[i]=i*0x010101;
  for (let i=0;i<16;i++) vga.dac_map[i]=i;
  vga.color_plane_enable=15;
  vga.line_compare=1023;
  vga.crtc_mode=0x43;
  return {vga,capture};
}

function raster(vga,{width=320,height=200,layout='chain4'}={}) {
  const chain=layout==='chain4', pel8=chain || layout==='mode-x';
  Object.assign(vga,{
    graphical_mode:true,
    attribute_mode:pel8?65:1, planar_mode:pel8?64:layout==='cga'?32:0,
    sequencer_memory_mode:chain?12:4, underline_location_register:chain?64:0,
    offset_register:width/(pel8?8:16),
    horizontal_display_enable_end:width/(pel8?4:8)-1,
    horizontal_blank_start:width/(pel8?4:8),
    vertical_display_enable_end:height-1,vertical_blank_start:height,max_scan_line:0,
  });
  vga.screen.set_mode(true);
  vga.update_vga_size();
  vga.complete_replot();
}

function setVbe(vga,register,value) {
  vga.port1CE_write(register);
  vga.port1CF_write(value);
}

function exact(frame) {
  const {indices,palette,width,height,rgba}=frame;
  assert.equal(indices.length,width*height);
  assert.equal(palette.length,768);
  for (let i=0;i<indices.length;i++) {
    const p=indices[i]*3;
    if (rgba[i*4]!==palette[p] || rgba[i*4+1]!==palette[p+1] || rgba[i*4+2]!==palette[p+2])
      assert.fail('Indexed output disagrees with v86 at pixel '+i);
  }
}

test('40/80 columns, 25/50 rows, CP437, blink, cursor, dual font pages and mode changes',async t=>{
  const {vga,capture}=await device(t);
  for (const [w,h] of [[40,25],[80,25],[80,50]]) {
    vga.offset_register=w/2;
    vga.max_scan_line=h===50?7:15;
    vga.attribute_mode=12;
    vga.set_size_text(w,h);
    vga.vga_memory_write_text_mode(0,0xdb);
    vga.vga_memory_write_text_mode(1,0x91);
    vga.cursor_address=w+7;
    vga.cursor_scanline_start=5;
    vga.cursor_scanline_end=7;
    const frame=capture.read();
    assert.equal(frame.mode,'text');
    assert.equal(frame.bytes.length,w*h);
    assert.equal(frame.bytes[0],0xdb);
    assert.equal(frame.flags[0],1);
    assert.equal(frame.fg[0],0x010101);
    assert.equal(frame.bg[0],0x010101);
    assert.equal(frame.cursor.row,1);
    assert.equal(frame.cursor.col,7);
    assert.equal(frame.cursor.visible,true);
    assert.equal(frame.cursor.start,5);
    assert.equal(frame.font,null);
    assert.equal(capture.read(),null);
  }
  vga.character_map_select=1;
  vga.plane2[2*8192+0xdb*32]=0x81;
  vga.set_font_page();
  const dual=capture.read();
  assert.equal(dual.flags[0],3);
  assert.equal(dual.font.a.length,8192);
  assert.equal(dual.font.b.length,8192);
  assert.equal(dual.font.b[0xdb*32],0x81);
  assert.equal(dual.font.width,9);
  assert.equal(dual.font.height,8);
  assert.equal(dual.font.lineGraphics,true);
  raster(vga);
  assert.equal(capture.read().mode,'graphics');
  vga.graphical_mode=false;
  vga.screen.set_mode(false);
  vga.set_size_text(80,25);
  assert.equal(capture.read().mode,'text');
});

test('CGA shift and EGA planar pixels survive remapped DAC colours',async t=>{
  const {vga,capture}=await device(t);
  raster(vga,{layout:'cga'});
  vga.plane_write_bm=1;
  vga.vga_memory_write_graphical(0,0x1b);
  const cga=capture.read();
  assert.deepEqual([...cga.indices.subarray(0,4)],[0,1,2,3]);
  exact(cga);
  raster(vga,{layout:'planar',width:640,height:350});
  vga.plane_write_bm=5;
  vga.vga_memory_write_graphical(0,128);
  vga.dac_map[5]=0x21;
  vga.color_select=9;
  vga.attribute_mode|=128;
  const ega=capture.read();
  assert.equal(ega.width,640);
  assert.equal(ega.indices[0],5);
  assert.equal(ega.palette[15],0x91);
  exact(ega);
});

test('VGA chain-4 preserves duplicate colours, DAC cycling and blanking',async t=>{
  const {vga,capture}=await device(t);
  raster(vga);
  vga.vga_memory_write_graphical(0,23);
  vga.vga_memory_write_graphical(1,24);
  vga.vga256_palette[23]=vga.vga256_palette[24];
  const first=capture.read();
  assert.equal(first.layout,'chain4');
  assert.deepEqual([...first.indices.subarray(0,2)],[23,24]);
  exact(first);
  assert.equal(capture.read(),null);
  vga.port3C8_write(23);
  for (const channel of [63,0,0]) vga.port3C9_write(channel);
  const cycle=capture.read();
  assert.equal(cycle.indices[0],23);
  assert.equal(cycle.palette[23*3],255);
  exact(cycle);
  vga.clocking_mode|=32;
  vga.update_layers();
  const blank=capture.read();
  assert.equal(blank.indices.some(Boolean),false);
  assert.equal(blank.rgba[3],255);
  exact(blank);
  vga.clocking_mode=0;
  vga.update_layers();
  assert.equal(capture.read().indices[0],23);
});

test('unchained Mode X resolves all four planes, page flip, panning and split screen',async t=>{
  const {vga,capture}=await device(t);
  raster(vga,{layout:'mode-x',height:240});
  const page=320*240/4;
  for (let i=0;i<4;i++) {
    vga.plane_write_bm=1<<i;
    vga.vga_memory_write_graphical(0,i+1);
    vga.vga_memory_write_graphical(page,i+101);
  }
  const first=capture.read();
  assert.equal(first.layout,'mode-x');
  assert.deepEqual([...first.indices.subarray(0,4)],[1,2,3,4]);
  exact(first);
  vga.start_address=page;
  capture.read(); // Retrace latches the new CRTC start.
  const second=capture.read();
  assert.deepEqual([...second.indices.subarray(0,4)],[101,102,103,104]);
  exact(second);
  vga.horizontal_panning=4;
  vga.attribute_mode|=32;
  vga.line_compare=119;
  vga.update_layers();
  const split=capture.read();
  assert.equal(split.indices[0],103);
  assert.equal(split.indices[320*120],1);
  exact(split);
});

test('VBE 800×600 indexed pages and high-colour dirty rows use the v86 device',async t=>{
  const {vga,capture}=await device(t);
  setVbe(vga,1,800);
  setVbe(vga,2,600);
  setVbe(vga,3,8);
  setVbe(vga,4,1);
  vga.svga_memory[800*600-1]=17;
  vga.svga_memory[800*600]=42;
  const first=capture.read();
  assert.equal(first.layout,'svga');
  assert.equal(first.indices.at(-1),17);
  exact(first);
  setVbe(vga,9,600);
  const flip=capture.read();
  assert.equal(flip.indices[0],42);
  exact(flip);
  for (const bpp of [15,16,24,32]) {
    setVbe(vga,4,0);
    setVbe(vga,3,bpp);
    setVbe(vga,4,1);
    vga.svga_memory.set(bpp<24 ? [31,0] : [255,0,0,0]);
    const direct=capture.read();
    assert.equal(direct.indices,undefined);
    assert.equal(direct.bpp,bpp);
    assert.equal(direct.rgba[0],0);
    assert.ok(direct.rgba[2]>=248,'blue in '+bpp+'bpp');
    assert.equal(capture.read(),null);
    if (bpp===32) {
      // A write through the linear frame buffer should not erase row zero.
      vga.cpu.write32(0xe0000000+800*400*4,0xff0000);
      const dirty=capture.read();
      assert.equal(dirty.rgba[2],255);
      assert.equal(dirty.rgba[800*400*4],255);
    }
  }
});

test('reject unbounded geometry and incompatible emulators before capture',async t=>{
  assert.throws(()=>captureVga({}),/Unsupported v86/);
  const {vga}=await device(t);
  for (const size of [[4096,256,4096,256],[640,480,640,1e8],[640,480,NaN,1]])
    assert.throws(()=>vga.set_size_graphical(...size,8),/geometry/);
});

test('opt-in Allegro pitch ignores 384 padding bytes per row',async t=>{
  const {vga,capture}=await device(t,true);
  setVbe(vga,1,640);setVbe(vga,2,480);setVbe(vga,3,8);setVbe(vga,4,1);
  vga.svga_memory[640]=19;
  vga.svga_memory[1024]=21;
  vga.svga_memory[479*1024+639]=240;
  const f=capture.read();
  assert.equal(f.indices[640],21);
  assert.equal(f.indices.at(-1),240);
  assert.ok(!f.indices.includes(19));
  exact(f);
});
