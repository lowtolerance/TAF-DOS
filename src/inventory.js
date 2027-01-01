// Compare interiors only after verifying every pixel of the frame.
export function normalizeSlot(key,w,border) {
  const bytes=Buffer.from(key,'hex'),color=bytes[0];
  for(let i=0;i<bytes.length;i++) {
    if(i>=w && i<bytes.length-w && i%w && i%w!==w-1) continue;
    if(bytes[i]!==color) return;
    bytes[i]=border;
  }
  return {color,key:bytes.toString('hex')};
}

export function inventoryHud(rule,reading,history) {
  const fields=history?.fields,previous=fields?.get(rule);
  if(!reading) {fields?.delete(rule);return [];}
  const {ids,active,value}=reading,{names,weapon}=rule.visual;
  const out=[];
  const add=(label,value)=>out.push({role:'inventory',label,value});
  add('PACK',value);
  if(active>=0) add(weapon?'WEAPON':'ACTIVE',names[ids[active]]);
  if(previous && history.now-previous.time<=1000) {
    const old=previous.ids;
    const changed=ids.flatMap((id,i)=>id===old[i]?[]:[i]);
    // Cancel matched copies first, including duplicates moved between slots.
    const remaining=old.filter(id=>id>=0),gained=[];
    for(const id of ids) if(id>=0) {
      const at=remaining.indexOf(id);
      if(at<0) gained.push(id);
      else remaining.splice(at,1);
    }
    if(changed.length===1 && remaining.length && gained.length)
      add('SWAP',names[remaining[0]]+' > '+names[gained[0]]);
    else if(changed.length===2 && changed.every(i=>ids[i]>=0) && !remaining.length && !gained.length)
      add('SWAP',names[ids[changed[0]]]+' / '+names[ids[changed[1]]]);
    else {
      for(const id of gained) add('PICKUP',names[id]);
      for(const id of remaining) add('LOST',names[id]);
    }
    if(weapon && active>=0 && previous.equipped>=0 && ids[active]!==previous.equipped)
      add('EQUIP',names[previous.equipped]+' > '+names[ids[active]]);
  }
  fields?.set(rule,{ids,time:history.now,equipped:active<0?-1:ids[active]});
  ids.forEach((id,i)=>{if(id>=0) add('SLOT '+(i+1),names[id]);});
  return out;
}

export function textPack(frame) {
  const rows=[],seen=new Set();
  let heading=false;
  for(let y=0;y<frame.height;y++) {
    const line=Buffer.from(frame.bytes.subarray(y*frame.width,(y+1)*frame.width)).toString('latin1').trim();
    if(/^Inventory(?:$|:)/i.test(line)) {heading=true;continue;}
    if(!heading) continue;
    const m=/^([a-zA-Z]) - ([ -~]{1,65})$/.exec(line);
    if(!m) continue;
    if(seen.has(m[1]) || rows.length>=16) return [];
    seen.add(m[1]);
    const weapon=m[2].endsWith(' (weapon)');
    rows.push({role:'inventory',label:weapon?'WEAPON '+m[1]:'ITEM '+m[1],value:m[2].replace(/ \(weapon\)$/,'')});
  }
  return rows.length>=2?rows:[];
}
