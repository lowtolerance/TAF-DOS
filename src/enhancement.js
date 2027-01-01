import {interfaceSpec,visibleInterface} from './interface.js';
import {readHud,validateHud} from './hud.js';
// Pure presentation metadata. Never interpret commands, paths or terminal escapes.
import {glyphs} from '../scripts/console-tty.js';

function requireField(ok) {
  if (!ok) throw Error('TAF-DOS package: invalid enhancement profile');
}
function fields(o,keys) {
  requireField(o && Object.getPrototypeOf(o)===Object.prototype &&
    Object.keys(o).every(k=>keys.includes(k)));
}
const integer=(x,n)=>Number.isInteger(x) && x>=0 && x<n;
function label(s,n=80) {
  requireField(typeof s==='string' && s.trim() && s.length<=n && /^[ -~]+$/.test(s));
  return s;
}
function list(items,n,parse) {
  requireField(Array.isArray(items) && items.length<=n);
  return Array.from(items,parse);
}

export function validateEnhancement(profile) {
  fields(profile,['version','scenes']);
  requireField(profile.version===1 && profile.scenes?.length>0);
  return {version:1,scenes:list(profile.scenes,16,s=>{
    fields(s,['mode','width','height','anchors','title','description','lines','actions','focus','meters','colors','hud','ui']);
    const {mode,width,height}=s, text=mode==='text';
    requireField((text || mode==='graphics') && integer(width-1,text?160:4096) &&
      integer(height-1,text?60:4096) && Number.isInteger(width) && Number.isInteger(height));
    const point=(x,y)=>integer(x,width) && integer(y,height);
    const anchors=list(s.anchors,8,a=>{
      fields(a,['x','y','value']);
      const {x,y,value}=a;
      requireField(point(x,y) && (text ? x+label(value).length<=width : integer(value,256)));
      return {x,y,value};
    });
    requireField(anchors.length>=(text?1:2));
    const lines=list(s.lines??[],10,a=>{
      fields(a,['x','y','length']);
      const {x,y,length}=a;
      requireField(text && point(x,y) && Number.isInteger(length) && length>0 && x+length<=width);
      return {x,y,length};
    });
    const actions=list(s.actions??[],8,a=>{
      fields(a,['key','label']);
      const key=label(a.key,6);
      requireField(/^([a-z0-9]|enter|space|up|down|left|right|escape)$/.test(key));
      return {key,label:label(a.label,36)};
    });
    requireField(new Set(actions.map(a=>a.key)).size===actions.length);
    const meters=list(s.meters??[],4,a=>{
      fields(a,['x','y','length','index','label']);
      const {x,y,length,index}=a;
      requireField(!text && point(x,y) && Number.isInteger(length) && length>0 &&
        x+length<=width && integer(index,256));
      return {x,y,length,index,label:label(a.label,24)};
    });
    const colors=list(s.colors??[],16,a=>{
      fields(a,['index','rgb']);
      requireField(!text && integer(a.index,256) && integer(a.rgb,0x1000000));
      return {index:a.index,rgb:a.rgb};
    });
    requireField(new Set(colors.map(a=>a.index)).size===colors.length);
    let focus;
    if (s.focus!==undefined) {
      fields(s.focus,['x','y','w','h']);
      const {x,y,w,h}=s.focus;
      requireField(!text && point(x,y) && Number.isInteger(w) && Number.isInteger(h) &&
        w>0 && h>0 && x+w<=width && y+h<=height);
      focus={x,y,w,h};
    }
    return {mode,width,height,anchors,title:label(s.title,48),description:label(s.description,160),
      lines,actions,meters,colors,...(s.ui!==undefined?{ui:interfaceSpec(s.ui,text,width,height)}:{}),...(s.hud!==undefined?{hud:validateHud(s.hud,mode,width,height)}:{}),...(focus?{focus}:{})};
  })};
}

// Stateless by default. Each live reader owns a separate scene history.
export function createFrameReader(profile) {
  const history={fields:new Map(),scene:null,now:0};
  return (frame,now=performance.now())=>{
    if(now<history.now) history.fields.clear();
    history.now=now;
    return describeFrame(frame,profile,history);
  };
}

export function describeFrame(frame,profile,history) {
  if (!profile) return null;
  const {width,height,mode,bytes,indices}=frame;
  const read=(x,y,n)=>Array.from(bytes.subarray(y*width+x,y*width+x+n),
    b=>b<32 || b===127 ? ' ' : glyphs[b]).join('');
  const s=profile.scenes.find(scene=>scene.mode===mode && scene.width===width &&
    scene.height===height && scene.anchors.every(({x,y,value})=>mode==='text' ?
      read(x,y,value.length)===value : indices?.[y*width+x]===value));
  if(history && history.scene!==s) {
    history.fields.clear();
    history.scene=s;
  }
  if (!s) return null;
  const {title,description,focus}=s;
  const ui=s.ui?visibleInterface(s.ui,frame):[];
  const actions=[...s.actions];
  for(const {key,value} of ui) if(key && actions.length<8 && !actions.some(a=>a.key===key))
    actions.push({key,label:value});
  const lines=s.lines.map(({x,y,length})=>read(x,y,length).trim()).filter(Boolean);
  for (const m of s.meters) {
    let filled=0;
    for (let x=0;x<m.length;x++) if (indices[m.y*width+m.x+x]===m.index) filled++;
    lines.push(m.label+' '+Math.round(100*filled/m.length)+'%');
  }
  const diagnostics=[];
  const hud=readHud(s.hud??[],frame,read,diagnostics,history);
  for(const {role,value} of ui)
    if(hud.length<16 && !hud.some(h=>h.value===value || h.value.endsWith('] '+value)))
      hud.push({role:role==='control'?'menu':role,label:role==='control'?'KEY':role==='menu'?'MENU':'TALK',value});
  const plain=[title,description,...hud.map(a=>a.label+" "+a.value),...lines,...actions.map(a=>'['+a.key+'] '+a.label)].join('\n');
  return {title,description,lines,actions,focus,colors:s.colors,plain,...(s.hud || ui.length?{hud}:{}),...(s.ui?{ui}:{}),...(diagnostics.length?{diagnostics}:{})};
}

// Keep the palette and crop RGBA and indexed planes together. The host
// can always present the original frame, including after a resize.
export function focusFrame(frame,view) {
  if (!view?.focus) return frame;
  const {x,y,w,h}=view.focus;
  const crop=(data,stride)=>{
    const out=Buffer.alloc(w*h*stride);
    for (let i=0;i<h;i++) {
      const start=((y+i)*frame.width+x)*stride;
      out.set(data.subarray(start,start+w*stride),i*w*stride);
    }
    return out;
  };
  return {...frame,width:w,height:h,squarePixels:true,
    rgba:crop(frame.rgba,4),indices:crop(frame.indices,1)};
}

// Optional contrast correction for the 16-color path. Preserve duplicate
// palette slots and never change the input used for full-color rendering.
export function contrastFrame(frame,view) {
  if (!view?.colors?.length) return frame;
  const palette=Buffer.from(frame.palette),rgba=Buffer.from(frame.rgba);
  const changed=new Uint8Array(256);
  for (const {index,rgb} of view.colors) {
    palette.writeUIntBE(rgb,index*3,3);
    changed[index]=1;
  }
  for (let i=0;i<frame.indices.length;i++) {
    const index=frame.indices[i];
    if (changed[index]) palette.copy(rgba,4*i,3*index,3*index+3);
  }
  return {...frame,palette,rgba};
}
