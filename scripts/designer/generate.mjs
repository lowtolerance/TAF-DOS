import {textPack} from '../../src/inventory.js';
import {recognize} from './recognize.mjs';
// D19. Only pixels and cells participate. Never use host identities, input
// history or an AI provider to classify a capture.
import {describeFrame,validateEnhancement} from '../../src/enhancement.js';

const plane=f=>f.mode==='text'?f.bytes:f.indices;
const sameSize=(a,b)=>a.mode===b.mode && a.width===b.width && a.height===b.height;
const ascii=b=>b>=32 && b<=126 ? String.fromCharCode(b):' ';
const row=(f,y)=>Array.from(f.bytes.subarray(y*f.width,(y+1)*f.width),ascii).join('');

function related(a,b) {
  if (!sameSize(a,b)) return false;
  if (a.mode==='text') {
    if(textPack(a).length && textPack(b).length) {
      for(let y=0;y<a.height;y++) {
        const x=row(a,y).indexOf('Inventory:');
        if(x>=0 && row(b,y).indexOf('Inventory:')===x) return true;
      }
    }
    // Normalize numbers, but retain menu shortcuts and changing headings.
    for (let y=0;y<a.height;y++) {
      const key=f=>row(f,y).replace(/\[[a-z0-9]\]|\d+/gi,m=>m.startsWith('[')?m:'#').replace(/ +/g,' ');
      if (key(a)!==key(b)) return false;
    }
    return true;
  }
  let diff=0;
  for (let i=0;i<a.indices.length;i++)
    if (a.indices[i]!==b.indices[i] && ++diff>a.indices.length*.1) return false;
  return true;
}

function analyze(group,others,n) {
  const [f]=group,{mode,width,height}=f;
  const scene={mode,width,height,title:'Screen '+n,description:'Review the selected screen regions.',
    anchors:[],actions:[],lines:[]};
  const data=plane(f),changed=new Uint8Array(data.length);
  let count=0,left=width,right=-1,top=height,bottom=-1;
  for (const g of group.slice(1)) {
    const next=plane(g);
    for (let i=0;i<data.length;i++) if (!changed[i] && data[i]!==next[i]) {
      count++;changed[i]=1;
      const x=i%width,y=Math.floor(i/width);
      left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
    }
  }
  const bounds=count?{x:left,y:top,w:right-left+1,h:bottom-top+1}:null;
  const peers=others.filter(g=>sameSize(f,g));
  const candidates=[];
  if (mode==='text') {
    const rows=[];
    for(let y=0;y<height;y++) {
      const text=row(f,y);
      const variable=changed.subarray(y*width,(y+1)*width).includes(1);
      if (variable || text.trim()) rows.push({y,variable});
      // Keep numbers out of anchors, even if they haven't changed yet.
      const stable=Array.from(text,(c,x)=>changed[y*width+x] || /\d/.test(c) ||
        f.bytes[y*width+x]>126 || f.bytes[y*width+x]<32?'\0':c).join('');
      for(const m of stable.matchAll(/[^\0]+/g)) {
        const value=m[0].trim().slice(0,80).trimEnd();
        if (!/[a-z]{2}/i.test(value)) continue;
        const x=m.index+m[0].indexOf(value);
        candidates.push({x,y,value});
      }
      if (!variable) for (const m of text.matchAll(/\[([a-z0-9])\]\s*([^[]+)/gi)) {
        const key=m[1].toLowerCase(),label=m[2].trim().slice(0,36);
        if (label && scene.actions.length<8 && !scene.actions.some(a=>a.key===key))
          scene.actions.push({key,label});
      }
    }
    const keep=rows.sort((a,b)=>Number(b.variable)-Number(a.variable)).slice(0,10);
    scene.lines=keep.sort((a,b)=>a.y-b.y).map(({y})=>({x:0,y,length:width}));
  } else {
    // Sample across the screen, plus the first stable distinguishing
    // pixel for every competing capture, including very small details.
    const seen=new Set();
    function add(i) {
      if (!changed[i] && !seen.has(i)) {
        seen.add(i);
        candidates.push({x:i%width,y:Math.floor(i/width),value:data[i]});
      }
    }
    for (const peer of peers) for(let i=0;i<data.length;i++) {
      if (!changed[i] && peer.indices[i]!==data[i]) {add(i);break;}
    }
    for(let y=0;y<height;y+=Math.max(1,Math.floor(height/18)))
      for(let x=0;x<width;x+=Math.max(1,Math.floor(width/24))) add(y*width+x);
    if (bounds && bounds.w*bounds.h<width*height*.5) {
      const x=Math.max(0,left-8),y=Math.max(0,top-8);
      scene.focus={x,y,w:Math.min(width,right+9)-x,h:Math.min(height,bottom+9)-y};
    }
  }
  // Greedily exclude the most competing screens with each stable anchor.
  const conflicts=(a,g)=>mode==='text'?
    row(g,a.y).slice(a.x,a.x+a.value.length)!==a.value:g.indices[a.y*width+a.x]!==a.value;
  let remaining=peers;
  while (candidates.length && scene.anchors.length<8) {
    let best=-1,score=-1;
    for(const [i,a] of candidates.entries()) {
      const separated=remaining.filter(g=>conflicts(a,g)).length;
      const quality=mode==='text'?Math.min(32,a.value.length):
        Math.min(1,...scene.anchors.map(b=>Math.hypot((b.x-a.x)/width,(b.y-a.y)/height)));
      const rank=100*separated+quality;
      if(rank>score){best=i;score=rank;}
    }
    const [anchor]=candidates.splice(best,1);
    scene.anchors.push(anchor);
    remaining=remaining.filter(g=>!conflicts(anchor,g));
    if (!remaining.length && scene.anchors.length>=2) break;
  }
  if (remaining.length || scene.anchors.length<(mode==='text'?1:2))
    throw Error('No reliable anchors for screen '+n+'. Remove ambiguous captures or use the manual editor.');
  if(mode==='text' && group.every(g=>textPack(g).length)) {
    for(let y=0;y<height;y++) {
      const value='Inventory:',x=row(f,y).indexOf(value);
      const matches=g=>g.mode==='text' && g.width===width && g.height===height && row(g,y).indexOf(value)===x;
      if(x>=0 && group.every(matches) && !peers.some(matches)) {
        scene.anchors=[{x,y,value}];
        break;
      }
    }
  }
  if(mode==='text') scene.title=scene.anchors[0].value.slice(0,48).trim();
  scene.description=mode==='text'?'Read the current DOS screen and available choices.':
    scene.focus?'Detail around the changing region.':'Full indexed graphics screen.';
  const hud=recognize(f);
  if(hud.length) scene.hud=hud;
  return {scene,count,bounds,stable:data.length-count};
}

export function generate(frames,{single=false}={}) {
  if(frames.length<(single?1:2) || frames.length>16) throw Error('Collect 2 to 16 captures');
  const groups=[];
  for (const f of frames) {
    const group=groups.find(g=>g.every(other=>related(f,other)));
    if(group) group.push(f);
    else groups.push([f]);
  }
  const reports=groups.map((g,i)=>analyze(g,frames.filter(f=>!g.includes(f)),i+1));
  const profile=validateEnhancement({version:1,scenes:reports.map(r=>r.scene)});
  const matches=frames.map(f=>{
    const ids=profile.scenes.flatMap((s,i)=>describeFrame(f,{scenes:[s]})?[i]:[]);
    if (ids.length!==1 || !groups[ids[0]].includes(f)) throw Error('Conflicting scene rules. Review manually.');
    return ids[0];
  });
  return {profile,matches,reports:reports.map(({scene,...r},i)=>({...r,samples:groups[i].length}))};
}
