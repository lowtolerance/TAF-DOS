import {fontSpec,maskAt,readBitmap,builtIn,endsAtGap} from '../../src/bitmap-font.js';
import {validateHud} from '../../src/hud.js';

function check(ok) {if(!ok) throw Error('Check the grid, indices and sample labels. Each glyph must have one unique mask.');}
export function bindBitmap(frame,{box,role,font,sample}) {
  const {x,y,w,h}=box??{};
  check(frame.mode==='graphics' && frame.indices && [x,y,w,h].every(Number.isInteger) &&
    x>=0 && y>=0 && w>0 && h>0 && x+w<=frame.width && y+h<=frame.height);
  if(sample) {
    check(typeof sample==='string' && /^[ -~]{1,40}$/.test(sample) && w%sample.length===0);
    const grid={ink:font?.ink,paper:font?.paper,w:w/sample.length,h,scale:1};
    check(grid.w<=16 && h<=24);
    const glyphs={...font?.glyphs};
    if(font?.glyphs) check(font.w===grid.w && font.h===h && font.scale===1);
    for(const [i,ch] of [...sample].entries()) {
      const mask=maskAt(frame,x+i*grid.w,y,grid);
      check(mask && (!glyphs[ch]||glyphs[ch]===mask));
      glyphs[ch]=mask;
    }
    font=fontSpec({...grid,glyphs});
  } else font=fontSpec(font);
  check(h===font.h*font.scale);
  const [rule]=validateHud([{role,x,y,font,length:w/(font.w*font.scale)}],'graphics',frame.width,frame.height);
  const value=readBitmap(frame,rule);
  check(value?.trim());
  return {rule,value};
}

// Find high-contrast built-in label glyphs followed by one value. Bound the
// scan to the design stage. The resulting rules read only the value cells.
const names={HP:'health',HEALTH:'health',LIVES:'lives',TIME:'timer',TIMER:'timer',TRIES:'tries',SEQUENCE:'sequence',AMMO:'ammo',FUEL:'fuel',SCORE:'score',ARM:'armor',PACK:'inventory',MP:'mana'};
const first=new Set(Object.keys(names).map(label=>builtIn[label[0]]));
export function detectBitmap(frame) {
  const {width,height,indices}=frame,rules=[];
  if(!indices || width*height>1048576) return rules;
  for(const scale of [1,2,3]) {
    const pitch=6*scale;
    for(let y=0;y<=height-7*scale;y++) for(let x=0;x<=width-4*pitch;x++) {
      const pos=y*width+x,paper=indices[pos+5*scale];
      // Origin must be immediately after background or at the left edge.
      if(x && indices[pos-1]!==paper) continue;
      const ink=indices[pos]===paper?indices[pos+scale]:indices[pos];
      if(ink===paper || indices[pos+width*scale+5*scale]!==paper) continue;
      const font={w:6,h:7,ink,paper,scale};
      if(!first.has(maskAt(frame,x,y,font))) continue;
      let label='';
      const at=i=>readBitmap(frame,{x:x+i*pitch,y,font,length:1});
      for(let i=0;i<10 && /^[A-Z]$/.test(at(i)??'');i++) label+=at(i);
      if(!Object.hasOwn(names,label)||![' ',':'].includes(at(label.length))) continue;
      const role=names[label];
      let prefix=label+at(label.length);
      while(prefix.length<12 && at(prefix.length)===' ') prefix+=' ';
      const start=prefix.length;
      let value='';
      for(let i=start;i<start+40;i++) {
        const ch=at(i);
        if(!ch || ch===' ') break;
        value+=ch;
      }
      if(!value || (role!=='inventory' && !/^\d{1,9}(?:\/\d{1,9}|%)?$/.test(value))) continue;
      const rule={role,x:x+start*pitch,y,length:value.length,font,prefix};
      if(!endsAtGap(frame,rule)) continue;
      rules.push(rule);
      if(rules.length===8) return rules;
      x+=(start+value.length)*pitch-1;
    }
  }
  return rules;
}
