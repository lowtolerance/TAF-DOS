// Bounded indexed regions only. A partial match never supplies a count.
function check(ok) {if(!ok) throw Error('Invalid visual HUD binding');}
const byte=v=>Number.isInteger(v)&&v>=0&&v<=255;
export function visualSpec(item,width,height) {
  const {role,x,y,length,meaning,visual:v}=item;
  check(Object.keys(item).every(k=>['role','x','y','length','meaning','visual'].includes(k)) &&
    [x,y,length].every(Number.isInteger) && x>=0 && y>=0 && length>0 &&
    v && Object.getPrototypeOf(v)===Object.prototype);
  if(role==='gauge') {
    const {vertical,thickness,border,fill,empty}=v;
    check(['meter','health','ammo','fuel','armor'].includes(meaning) &&
      Object.keys(v).every(k=>['vertical','thickness','border','fill','empty'].includes(k)) &&
      typeof vertical==='boolean' && Number.isInteger(thickness) && thickness>=3 && thickness<=32 &&
      length>=12 && length<=1024 && [border,fill,empty].every(byte) &&
      new Set([border,fill,empty]).size===3 && x>0 && y>0 &&
      x+(vertical?thickness:length)<width && y+(vertical?length:thickness)<height);
    return {role,x,y,length,meaning,visual:{vertical,thickness,border,fill,empty}};
  }
  const {h,step,count,paper,empty,tiles}=v;
  const pack=meaning==='inventory';
  check(role==='icons' && ['health','ammo','lives','inventory'].includes(meaning) &&
    Object.keys(v).every(k=>['h','step','count','paper','empty','tiles'].includes(k)) &&
    [h,step,count].every(Number.isInteger) && byte(paper) &&
    length>=3 && length<=32 && h>=4 && h<=32 && step>length && step<=48 &&
    count>=2 && count<=16 && x+(count-1)*step+length<=width && y+h<=height);
  const valid=t=>typeof t==='string' && t.length===2*length*h && /^[0-9a-f]+$/.test(t);
  const blank=Buffer.alloc(h*length,paper).toString('hex');
  check(valid(empty) && (pack?empty!==blank:empty===blank) &&
    Array.isArray(tiles) && tiles.length>=1 && tiles.length<=(pack?16:1) &&
    Array.from(tiles).every(t=>valid(t)&&t!==empty&&t!==blank));
  return {role,x,y,length,meaning,visual:{h,step,count,paper,empty,tiles:[...tiles]}};
}

export function tile(f,x,y,w,h) {
  let out='';
  for(let j=0;j<h;j++) {
    const i=(y+j)*f.width+x;
    out+=Buffer.from(f.indices.subarray(i,i+w)).toString('hex');
  }
  return out;
}
function visible(f,a,b) {
  return !f.palette || [0,1,2].some(c=>Math.abs(f.palette[a*3+c]-f.palette[b*3+c])>=16);
}
function gauge(f,{x,y,length,visual:v}) {
  const {vertical,thickness,border,fill,empty}=v;
  if(!visible(f,fill,empty) || !visible(f,border,empty)) return;
  let filled=0;
  for(let i=-1;i<=length;i++) for(let j=-1;j<=thickness;j++) {
    const k=vertical?(y+length-1-i)*f.width+x+j:(y+j)*f.width+x+i;
    const pixel=f.indices[k];
    if(i<0 || j<0 || i===length || j===thickness) {
      if(pixel!==border) return;
    } else {
      if(!j && pixel===fill && filled===i) filled++;
      if(pixel!==(i<filled?fill:empty)) return;
    }
  }
  return {value:Math.round(100*filled/length)+'%',ratio:filled/length};
}
export function readVisual(f,rule) {
  if(!f.indices) return;
  if(rule.role==='gauge') return gauge(f,rule);
  const {x,y,length,meaning,visual:{step,h,count,paper,empty,tiles}}=rule;
  const pack=meaning==='inventory';
  if(pack && !visible(f,parseInt(empty.slice(0,2),16),parseInt(empty.slice((length+1)*2,(length+2)*2),16))) return;
  // Some VGA games shift the complete status row during a page flip.
  for(const dy of pack?[0]:[0,1,-1,2,-2]) {
    if(y+dy<0 || y+dy+h>f.height) continue;
    let n=0,ok=true;
    for(let i=0;i<count;i++) {
      const key=tile(f,x+i*step,y+dy,length,h);
      if(key===empty) continue;
      if(!tiles.includes(key) || (!pack && i!==n) ||
          !Buffer.from(key,'hex').some(c=>visible(f,c,paper))) {ok=false;break;}
      n++;
    }
    if(ok && (n || pack)) {
      const next=x+count*step;
      if(next+length<=f.width) {
        const extra=tile(f,next,y+dy,length,h);
        if(tiles.includes(extra) || (pack && extra===empty)) return;
      }
      return {value:pack?n+'/'+count:String(n)};
    }
  }
}
