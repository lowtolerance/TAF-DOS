const $=id=>document.getElementById(id);
const status=s=>$('status').textContent=s;
const token=location.hash.slice(1);
const canvases=document.querySelectorAll('figure canvas');
const strips=Array.from(canvases,c=>{
  const el=document.createElement('canvas');
  el.hidden=true;
  el.style.aspectRatio='auto';
  c.after(el);
  return el;
});
for(const role of ['health','armor','ammo','score','fuel','mana','meter','inventory','dialogue','menu','healthMax'])
  $('role').add(new Option(role,role));
const coords=['x','y','w','h'];
let frame,values,profile,index=0,revision=0,selection=0,drag,requestId,proposal;
const history=[];
const scene=()=>profile.scenes[index];
const box=()=>Object.fromEntries(coords.map(id=>[id,Number($(id).value)]));
const decode=s=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0));
async function post(path,data={},binary=false) {
  const result=await fetch('/'+path,{method:'POST',headers:{'X-Designer':token},
    body:JSON.stringify({...data,serial:frame?.serial})});
  if (!result.ok) throw Error((await result.json()).error);
  return binary?result.blob():result.json();
}
function on(id,fn,event='click') {
  $(id).addEventListener(event,async e=>{try {await fn(e);}catch(err){status(err.message);}});
}
function paint(canvas,p) {
  const ctx=canvas.getContext('2d');
  if (p.rgb || p.rgba) {
    canvas.width=p.width;canvas.height=p.height;
    const data=decode(p.rgb||p.rgba),img=ctx.createImageData(p.width,p.height);
    for(let i=0,k=0;i<img.data.length;i+=4) {
      img.data[i]=data[k++];img.data[i+1]=data[k++];img.data[i+2]=data[k++];
      img.data[i+3]=255;
      if (p.rgba) k++;
    }
    ctx.putImageData(img,0,0);
    return;
  }
  canvas.width=p.cols*10;canvas.height=p.rows*20;
  const css=n=>'#'+n.toString(16).padStart(6,'0');
  ctx.font='16px monospace';
  p.data.forEach((cell,i)=>{
    if (!cell) return;
    const [ch,fg,bg]=cell,x=i%p.cols*10,y=Math.floor(i/p.cols)*20;
    ctx.fillStyle=css(bg);ctx.fillRect(x,y,10,20);
    ctx.fillStyle=css(fg);
    const block={'█':[0,0,10,20],'▀':[0,0,10,10],'▄':[0,10,10,10],'▌':[0,0,5,20],'▐':[5,0,5,20]}[ch];
    if (block) ctx.fillRect(x+block[0],y+block[1],block[2],block[3]);
    else ctx.fillText(ch,x,y+15,10);
  });
}
function pick() {
  const b=box();
  if (!Object.values(b).every(Number.isInteger)||b.x<0||b.y<0||b.w<1||b.h<1||
    b.x+b.w>frame.width||b.y+b.h>frame.height) throw Error('Choose a region inside the capture');
  return b;
}
function at(x,y){return values[y*frame.width+x];}
function line(x,y,w) {
  return Array.from(values.slice(y*frame.width+x,y*frame.width+x+w),v=>v>=32&&v<127?String.fromCharCode(v):' ').join('');
}
function resetAI() {
  selection++;requestId=proposal=null;
  $('ai').hidden=$('apply').hidden=$('inspectCrop').hidden=true;
  $('answer').textContent='';
}
const base=document.createElement('canvas');
function mark() {
  resetAI();
  const c=$('source'),ctx=c.getContext('2d');
  ctx.drawImage(base,0,0);
  $('sampleText').value='';
  const {x,y,w,h}=pick(),sx=c.width/frame.width,sy=c.height/frame.height;
  ctx.strokeStyle='#67ffdc';ctx.lineWidth=2;
  ctx.fillStyle='#67ffdc33';ctx.fillRect(x*sx,y*sy,w*sx,h*sy);
  ctx.strokeRect(x*sx,y*sy,w*sx,h*sy);
  $('sample').textContent=frame.mode==='text'?line(x,y,w).slice(0,28):'Index '+at(x,y);
}
function select(b){for (const id of coords) $(id).value=b[id];mark();}
for (const id of coords) on(id,mark,'change');
function point(e){
  const rect=$('source').getBoundingClientRect();
  return [Math.max(0,Math.min(frame.width-1,Math.floor((e.clientX-rect.left)*frame.width/rect.width))),
    Math.max(0,Math.min(frame.height-1,Math.floor((e.clientY-rect.top)*frame.height/rect.height)))];
}
on('source',e=>{
  $('source').setPointerCapture(e.pointerId);
  drag=point(e);select({x:drag[0],y:drag[1],w:1,h:1});
},'pointerdown');
on('source',e=>{
  if (!drag) return;
  const [x,y]=point(e);
  select({x:Math.min(x,drag[0]),y:Math.min(y,drag[1]),w:Math.abs(x-drag[0])+1,h:Math.abs(y-drag[1])+1});
},'pointermove');
on('source',()=>{drag=null;},'lostpointercapture');
function draft() {
  const {width,height,mode}=frame;
  const s={mode,width,height,title:frame.manifest.title,description:frame.manifest.description.slice(0,160),
    anchors:[],lines:[],actions:[],meters:[],colors:[]};
  if (mode==='graphics') {
    s.anchors=[{x:0,y:0,value:at(0,0)},{x:width-1,y:height-1,value:at(width-1,height-1)}];
    const region=pick();
    if (region.w!==width || region.h!==height) s.focus=region;
  } else {
    for (let y=0;y<height;y++) {
      const row=line(0,y,width),text=row.trim();
      if (!/[a-zA-Z]{2}/.test(text)) continue;
      const x=row.indexOf(text);
      if (s.anchors.length<2 && !text.startsWith('[')) s.anchors.push({x,y,value:text.slice(0,60)});
      const key=text.match(/^\[([a-z0-9])\]\s+(.+)/i);
      if (key && s.actions.length<8 && !s.actions.some(a=>a.key===key[1].toLowerCase()))
        s.actions.push({key:key[1].toLowerCase(),label:key[2].slice(0,36)});
      else if (s.lines.length<10) s.lines.push({x,y,length:text.length});
    }
  }
  return s;
}
function remember() {
  history.push([structuredClone(profile),index]);
  if (history.length>30) history.shift();
}
let tick;
function update() {
  if (candidate) discard();
  const s=scene();
  $('scene').replaceChildren(...profile.scenes.map((a,i)=>new Option((i+1)+' · '+a.title,i)));
  $('scene').value=index;
  $('title').value=s.title;$('desc').value=s.description;
  $('hint').textContent=s.anchors.length+' anchors · '+s.lines.length+' rows · '+s.actions.length+' keys · '+s.meters.length+' meters · '+s.colors.length+' colors';
  $('fields').textContent=s.hud?.map(b=>b.role==='pack'?'Inventory list':(b.meaning??b.role)+' ('+b.x+','+b.y+')').join(' · ') || 'No bindings. Select a value row or a partially filled bar.';
  $('raw').value=JSON.stringify(profile,null,2);
  $('undo').disabled=!history.length;
  $('remove').disabled=profile.scenes.length<2;
  $('add').disabled=profile.scenes.length>=16;
  resetAI();refresh();
}
function refresh() {
  const current=++revision;
  clearTimeout(tick);
  $('pack').disabled=$('json').disabled=true;
  tick=setTimeout(async()=>{
    try {
      const result=await post('preview',{profile,mode:$('mode').value,narrow:$('narrow').checked});
      if(current!==revision) return;
      result.tiers.forEach((p,i)=>{
        paint(canvases[i],p);
        strips[i].hidden=!result.hud;
        if(result.hud) paint(strips[i],result.hud[i]);
      });
      $('pixel').textContent=result.tiers[3].rgb?'04　Kitty · RGB565':'04　Kitty · native text';
      $('guide').textContent=result.plain;
      $('scores').textContent=result.diagnostics.map(d=>d.role+' '+d.confidence+'%'+
        (d.temporal?' · multi-frame':'')+(d.accepted?'':' · hidden ('+d.reason+')')).join('  /  ');
      const match=result.plain?profile.scenes.findIndex(s=>s.title===result.plain.split('\n')[0] && s.description===result.plain.split('\n')[1]):-1;
      status(match<0?'No matching scene · showing original':match===index?'Matched · '+scene().title:'Earlier or different match · scene '+(match+1));
      $('pack').disabled=$('json').disabled=false;
    }catch(e){
      if (current!==revision) return;
      status(e.message+' · check anchors and field limits');
      for (const c of [...canvases,...strips]) c.width=c.width;
      $('scores').textContent=$('guide').textContent='';
    }
  },65);
}
function edit(fn) {remember();fn(scene());update();}
async function grab() {
  const result=await post('capture');
  loadFrame(result);
  if (result.source && $('autoKeep').checked) $('collect').click();
}
function loadFrame(next) {
  if(next.waiting) {setTimeout(()=>grab().catch(e=>status(e.message)),200);return;}
  if(!next.source) throw Error(next.error);
  frame=next;values=decode(frame.values);
  const {manifest:m,width,height,mode}=frame;
  $('app').textContent=m.title+' · '+m.version;
  $('size').textContent=width+' × '+height+' / '+mode;
  $('bitmap').hidden=mode!=='graphics';
  $('ocrAI').hidden=!next.ai;
  $('roleAI').hidden=$('inspect').hidden=!next.ai;
  for(const id of ['focus','meter','rgb','contrast']) $(id).hidden=mode==='text';
  $('lines').hidden=mode!=='text';
  paint(base,frame.source);
  $('source').width=base.width;$('source').height=base.height;
  select({x:0,y:0,w:width,h:mode==='text'?1:height});
  if (!profile) {
    if(m.enhancement?.scenes.some(s=>s.hud?.some(a=>a.adaptive))) {
      $('proportional').checked=true;
      const bindings=m.enhancement.scenes.flatMap(s=>s.hud??[]).filter(a=>a.adaptive);
      const selected=bindings.find(a=>a.adaptive.confirm)??bindings.find(a=>a.role===$('role').value)??bindings[0];
      $('role').value=selected.role;
      const initial=selected.adaptive;
      $('joined').checked=!!initial.joined;
      $('overlap').value=initial.overlap??0;
      $('kerning').value=initial.kerning?.join(',')??'';
      $('glyphCount').value=String(initial.count??'');
      $('ocrFrames').value=initial.revision||initial.confirm?initial.frames:'';
      $('confirmFrames').checked=!!initial.confirm;
      $('revision').value=initial.revision?.join(',')??'';
      $('covers').value=initial.covers?.join(',')??'';
      $('fieldCopy').value=initial.copy?.join(',')??'';
      $('threshold').value=initial.threshold??95;
      $('tile').value=initial.tile?.join(',')??'';
      setMode();
    }
    const v=m.version.split('.').map(Number);v[2]++;
    $('version').value=v.join('.');
    profile=m.enhancement||{version:1,scenes:[draft()]};
  }
  const match=profile.scenes.findIndex(s=>s.mode===mode && s.width===width && s.height===height &&
    s.anchors.every(a=>mode==='text'?line(a.x,a.y,a.value.length)===a.value:at(a.x,a.y)===a.value));
  if (match>=0) index=match;
  update();
  if(frame.error) $('app').textContent+=' · '+frame.error;
}
on('capture',grab);
for(const id of ['moveMouse','clickMouse','centerPad','sweepPad','pressPad']) on(id,async()=>{
  await post('device',{id,dx:Number($('dx').value),dy:Number($('dy').value)});
  await new Promise(r=>setTimeout(r,350));
  await grab();
});
on('send',async()=>{await post('key',{key:$('key').value});await new Promise(r=>setTimeout(r,350));await grab();});
on('scene',()=>{index=Number($('scene').value);update();},'change');
on('undo',()=>{[profile,index]=history.pop();update();});
on('add',()=>edit(()=>{index=profile.scenes.length;profile.scenes.push(draft());}));
on('remove',()=>edit(()=>{profile.scenes.splice(index,1);index=0;}));
on('draft',()=>edit(()=>{profile.scenes[index]=draft();}));
for(const [id,key] of [['title','title'],['desc','description']])
  on(id,()=>edit(s=>{s[key]=$(id).value;}),'change');
for(const id of ['mode','narrow']) on(id,refresh,'change');
on('bind',()=>edit(s=>s.actions.push({key:$('action').value,label:$('label').value})));
for(const tool of ['anchor','lines','focus','meter','contrast']) on(tool,()=>{
  const {x,y,w,h}=pick(),v=at(x,y);
  if (scene().mode!==frame.mode || scene().width!==frame.width || scene().height!==frame.height)
    throw Error('Create a scene for this display mode first');
  edit(s=>{
    if(tool==='anchor') s.anchors.push({x,y,value:frame.mode==='text'?line(x,y,w):v});
    if(tool==='lines') for(let i=0;i<h;i++) s.lines.push({x,y:y+i,length:w});
    if(tool==='focus') s.focus={x,y,w,h};
    if(tool==='meter') s.meters.push({x,y,length:w,index:v,label:$('label').value||'Level'});
    if(tool==='contrast') s.colors=[...s.colors.filter(a=>a.index!==v),{index:v,rgb:parseInt($('rgb').value.slice(1),16)}];
  });
});
on('import',async()=>{
  const next=await post('check',{profile:JSON.parse($('raw').value)});
  remember();profile=next;index=0;update();
});
function download(blob,ext) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=frame.manifest.id+'-'+$('version').value+ext;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
on('json',async()=>download(new Blob([JSON.stringify(await post('check',{profile}),null,2)]),'.json'));
on('pack',async()=>download(await post('export',{profile,version:$('version').value},true),'.tafdos'));
function sameMode(){
  const s=scene();
  if(s.width!==frame.width || s.height!==frame.height || s.mode!==frame.mode)
    throw Error('Create a scene for the current capture first.');
}
on('recognize',async()=>{
  sameMode();
  const id=revision,rules=await post('recognize');
  if(id!==revision) return;
  if(!rules.length) throw Error('No clear matches. Select a region and bind it manually.');
  edit(s=>{s.hud=rules;});
});
on('unmap',()=>edit(s=>{delete s.hud;}));
on('map',()=>{
  sameMode();
  const {x,y,w}=pick(),role=$('role').value;
  const rule={role,x,y,length:w};
  if (frame.mode==='graphics') {
    if (['inventory','dialogue','menu'].includes(role)) throw Error('Select a numeric role for a bar.');
    rule.fill=at(x,y); rule.empty=at(x+w-1,y);
    if(rule.fill===rule.empty) throw Error('Select the interior of a partially filled bar.');
  }
  const next=(scene().hud||[]).filter(a=>a.x!==x||a.y!==y);
  if(next.length>=8) throw Error('Eight fields maximum.');
  edit(s=>{s.hud=[...next,rule];});
});
let trained;
function resetFont() {
  trained=null;
  $('fontInfo').textContent='Built-in alphabet';
}
function setMode(){
  resetFont();
  $('adaptiveOptions').hidden=!$('proportional').checked;
  $('fixedOptions').hidden=$('proportional').checked;
}
on('proportional',setMode,'change');
on('infer',async()=>{
  const id=selection,{inks}=await post('inks',{box:pick()});
  if(id!==selection) return;
  $('inks').value=inks.join(',');
  resetFont();
  status('Estimated '+inks.join(', ')+'. Verify before binding.');
});
for (const id of ['ink','paper','scale','inks']) on(id,resetFont,'change');
on('forget',resetFont);
async function bitmap(train) {
  sameMode();
  const id=selection,box=pick(),sample=train?$('sampleText').value:'';
  if(train && !sample) throw Error('Enter or review the exact characters in the selected row.');
  const font=trained??{w:6,h:7,scale:Number($('scale').value),ink:Number($('ink').value),paper:Number($('paper').value)};
  const proportional=$('proportional').checked;
  const tile=$('tile').value.trim(),overlap=Number($('overlap').value);
  const range=$('kerning').value.trim(),count=$('glyphCount').value.trim();
  const frames=Number($('ocrFrames').value),revision=$('revision').value.trim();
  const confirm=$('confirmFrames').checked;
  if(proportional && (confirm?(!frames || revision):!!frames!==!!revision))
    throw Error('For unmodified apps, set OCR frames and clear revision. For guest revisions, set both fields.');
  const covers=$('covers').value.trim(),copy=$('fieldCopy').value.trim();
  const numbers=s=>s.split(',').map(n=>n.trim()?Number(n):null);
  if(proportional && (((covers || frames) && !range) || ((copy || (frames && !confirm)) && !covers)))
    throw Error('Use kerning and count for multi-frame OCR. Duplicates and guest revisions require overlay indices.');
  if(proportional && (range||count) && (!range || !count || tile || overlap ||
      $('joined').checked || Number($('gap').value)))
    throw Error('Enter kerning and count together. Clear tile, overlap, touching and word gap.');
  const adaptive={...(range?{kerning:numbers(range),count:count.includes(',')?numbers(count):Number(count),
    ...(frames?(confirm?{frames,confirm:true}:{frames,revision:numbers(revision)}):{}),...(covers?{covers:numbers(covers)}:{}),...(copy?{copy:numbers(copy)}:{})}:{}),
    ...(tile?{tile:tile.split(',').map(s=>s.trim()?Number(s):null)}:{}),
    ...(overlap?{overlap}:{}),...($('joined').checked?{joined:true}:{}),inks:$('inks').value.split(',').map(i=>i.trim()?Number(i):null),
    threshold:Number($('threshold').value),space:Number($('gap').value),h:trained?.h??box.h,
    glyphs:trained?.glyphs};
  const {rule,value,confidence}=await post(proportional?'adaptive':'bitmap',
    {box,role:$('role').value,font,adaptive,sample,...(frames?{scene:scene()}:{})});
  if(id!==selection) return;
  if(train) {
    trained=rule.adaptive??rule.font;
    $('fontInfo').textContent='Learned '+Object.keys(trained.glyphs).length+' glyphs · '+(trained.w??'variable')+' × '+trained.h;
    $('sampleText').value='';
    return;
  }
  const next=[...(scene().hud??[])];
  const slot=next.findIndex(a=>a.x===box.x && a.y===box.y);
  if(slot<0 && next.length>=8) throw Error('Eight fields maximum.');
  next[slot<0?next.length:slot]=rule;
  edit(s=>{s.hud=next;});
  $('fontInfo').textContent='Bound '+rule.role+' · '+value+(confidence===undefined?'':' · '+confidence+'%');
}
on('train',()=>bitmap(true));
on('bindFont',()=>bitmap(false));
on('ocrAI',()=>inspect(false,true));
on('roleAI',()=>inspect(true));
on('inspect',()=>inspect(false));
async function inspect(role,transcribe=false){
  resetAI();
  const id=selection,b=pick(),review=await post('inspect',{box:b,role,transcribe});
  if (id!==selection) return;
  requestId=review.id;$('ai').hidden=false;
  $('request').textContent=review.model+' · '+JSON.stringify(review.request,null,2);
  if(review.crop) {
    $('inspectCrop').hidden=false;
    paint($('inspectCrop'),{rgba:review.crop,width:b.w,height:b.h});
  }
  $('confirm').hidden=!review.enabled;
  $('ai').scrollIntoView({block:'nearest'});
}
on('confirm',async()=>{
  const id=selection;$('confirm').hidden=true;
  const r=await post('suggest',{id:requestId});
  if(id!==selection) return;
  proposal=r;
  $('apply').textContent=r.transcribe?'Copy sample for review':r.role?'Select suggested role':'Use description';
  $('answer').textContent=r.answer+' ('+r.refs.join(', ')+')';
  $('apply').hidden=false;
});
on('apply',()=>{
  if(proposal.transcribe){$('sampleText').value=proposal.answer;resetAI();status('Verify every character before learning.');}
  else if(proposal.role){$('role').value=proposal.answer;resetAI();status('Check the selection and choose Bind selection.');}
  else edit(s=>{s.description=proposal.answer;});
});

let candidate=null,epoch=0;
function discard() {
  epoch++;
  candidate=null;
  $('proposal').hidden=true;
  $('rules').textContent=$('report').textContent='';
  $('samples').replaceChildren();
  $('studyStatus').textContent='No proposal applied. The editor keeps your current draft.';
}
on('discard',discard);
let watching=false;
function studyControls(active,count) {
  watching=active;
  $('numbers').disabled=active;
  $('watch').textContent=active?'Finish & generate':'Auto study';
  $('autoKeep').checked=false;
  $('count').textContent=count+' / 16 captures';
  $('collect').disabled=$('autoKeep').disabled=active;
  $('pop').disabled=active || !count;
  $('clear').disabled=!active && !count;
  $('generate').disabled=active || count<2;
}
on('learnInventory',async()=>{
  const sample=$('sampleText').value,box=pick(),ink=$('inventoryInk').value;
  const info=await post('learn-inventory',{box,sample,ink:ink===''?null:Number(ink),gap:Number($('inventoryGap').value)});
  discard();
  $('inventoryInfo').textContent=info.count+' letters · '+info.h+' px high · ink '+info.ink+' · word gap '+info.gap;
});
on('resetInventory',async()=>{
  await post('reset-inventory');
  discard();
  $('inventoryInfo').textContent='No screen letters learned';
  $('inventoryInk').value=$('inventoryGap').value='';
});
on('watch',async()=>{
  discard();
  const ticket=epoch;
  $('watch').disabled=true;
  try {
    const {count}=await post(watching?'finish':'watch',{numbers:$('numbers').checked});
    if(ticket!==epoch) return;
    studyControls(!watching,count);
    if(watching) {
      $('studyStatus').textContent='Observing locally. Navigate normally, then finish. Clear cancels and removes samples.';
      return;
    }
    $('studyStatus').textContent='Checking detected fields against captured scenes…';
    const result=await post('draft',{inventory:JSON.parse($('itemGrid').value.trim()||'null')});
    if(ticket===epoch) showStudy(result);
  } catch(e){$('studyStatus').textContent=e.message;}
  finally {$('watch').disabled=false;}
});
for (const op of ['collect','pop','clear']) on(op,async()=>{
  try {
    const {count}=await post(op);
    if(op==='clear') studyControls(false,0);
    if (op==='clear' || count===16) $('autoKeep').checked=false;
    discard();
    $('count').textContent=count+' / 16 captures';
    $('generate').disabled=count<2;
    $('pop').disabled=$('clear').disabled=!count;
    $('studyStatus').textContent=count?'Review only. No samples are sent to a model.':'Samples cleared. The current screen and editor remain open.';
  }catch(e){$('studyStatus').textContent=e.message;}
});
function showStudy(result) {
  candidate=result;
  $('proposal').hidden=false;
  $('rules').textContent=JSON.stringify(result.profile,null,2);
  $('samples').replaceChildren(...result.matches.map((i,k)=>new Option('Capture '+(k+1)+' / Scene '+(i+1),k)));
  $('meanings').replaceChildren();
  for(const [i,scene] of result.profile.scenes.entries()) for(const rule of scene.hud??[]) {
    if(rule.role!=='counter' && !rule.visual && !rule.items) continue;
    const evidence=result.reports[i].meanings?.find(m=>m.x===rule.x && m.y===rule.y);
    const label=document.createElement('label'),select=document.createElement('select');
    const choices=rule.items?['inventory']:rule.role==='gauge'?['meter','health','ammo','armor','fuel']:
      rule.role==='icons'?(rule.meaning==='inventory'?['inventory']:['lives','health','ammo']):
      ['number','score','health','ammo','lives','timer','tries','sequence'];
    for(const option of choices)
      select.add(new Option(option,option));
    select.value=rule.items?'inventory':rule.meaning??'number';
    select.disabled=!!rule.items;
    select.onchange=()=>{
      if(select.value==='number') delete rule.meaning;
      else rule.meaning=select.value;
      $('rules').textContent=JSON.stringify(result.profile,null,2);
    };
    const hint=rule.role==='gauge'?(rule.visual.vertical?'Bottom-up gauge':'Left-to-right gauge'):
      rule.role==='icons'?rule.visual.count+' repeated slots':evidence?.reason;
    label.append('Scene '+(i+1)+' · '+rule.x+','+rule.y+' ',select,' '+(hint??'Review label'));
    $('meanings').append(label,document.createElement('br'));
    const v=rule.visual??rule.items;
    if(!v?.names) continue;
    const refresh=()=>{$('rules').textContent=JSON.stringify(result.profile,null,2);};
    for(const [j,key] of v.tiles.entries()) {
      const icon=document.createElement('canvas'),input=document.createElement('input');
      const palette=result.reports[i].palette;
      icon.width=rule.length;
      icon.height=v.h;
      const ctx=icon.getContext('2d');
      for(let k=0;k<key.length/2;k++) {
        const c=parseInt(key.slice(2*k,2*k+2),16);
        ctx.fillStyle='rgb('+(palette?palette.slice(c*3,c*3+3):[c,c,c]).join(',')+')';
        ctx.fillRect(k%rule.length,Math.floor(k/rule.length),1,1);
      }
      input.value=v.names[j];
      input.maxLength=rule.items?32:12;
      input.setAttribute('aria-label','Item '+(j+1)+' name');
      input.oninput=()=>{v.names[j]=input.value;refresh();};
      $('meanings').append(icon,input,document.createElement('br'));
    }
    if(v.highlight!==undefined) {
      const confirm=document.createElement('label'),box=document.createElement('input');
      box.type='checkbox';
      box.checked=v.weapon===true;
      box.onchange=()=>{v.weapon=box.checked;refresh();};
      confirm.append(box,' Highlight means equipped weapon');
      $('meanings').append(confirm);
    }
  }
  $('report').textContent=result.reports.map((r,i)=>{
    const scene=result.profile.scenes[i];
    const ids=result.matches.flatMap((v,k)=>v===i?[k+1]:[]).join(', ');
    return (i+1)+'. '+scene.title+'  ·  captures '+ids+'  ·  '+scene.anchors.length+' anchors  ·  '+
      (r.samples===1?'Single sample, verify stability':r.stable+' stable / '+r.count+' changed')+
      (r.fields?'  ·  '+(r.fields.join(', ')||'No verified HUD fields'):'')+
      (scene.hud??[]).filter(a=>a.role==='counter').map(a=>
        '  ·  Number at '+a.x+','+a.y+' learned digits '+Object.keys(a.font.glyphs).join('')).join('')+
      (r.phrases?'  ·  Check inferred labels '+r.phrases.join(', '):'')+
      (r.inventory?'  ·  '+r.inventory:'')+
      (r.bounds?'  ·  change at '+r.bounds.x+','+r.bounds.y+' ('+r.bounds.w+' × '+r.bounds.h+')':'');
  }).join('\n');
  $('studyStatus').textContent='Each capture matched one rule. Check the proposed text for private values. Previews use your current draft until acceptance.';
}
on('generate',async()=>{
  discard();
  const ticket=epoch;
  try {
    const result=await post('generate');
    if (ticket===epoch) showStudy(result);
  } catch(e){$('studyStatus').textContent=e.message;}
});
on('recall',async()=>{
  const index=Number($('samples').value),result=candidate;
  const next=await post('recall',{index});
  if (candidate!==result) return;
  loadFrame(next);
  showStudy(result);
  $('samples').value=index;
});
on('accept',()=>{
  const result=candidate;
  for(const scene of result.profile.scenes) for(const rule of scene.hud??[]) {
    const names=rule.visual?.names??rule.items?.names;
    const valid=rule.items?/^[a-z][a-z0-9 ._-]{1,31}$/i:/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,11}$/;
    if(names && (names.some(n=>!valid.test(n) || n!==n.trim()) ||
        new Set(names.map(n=>n.toLowerCase())).size!==names.length))
      throw Error('Use unique item names starting with a letter or digit. Use letters, digits, spaces, dots, underscores or dashes.');
  }
  remember();
  profile=result.profile;
  index=0;
  discard();
  loadFrame(frame);
  $('studyStatus').textContent='Proposal applied to this draft. Undo restores the previous profile. Export separately after review.';
});
post('begin').then(grab).catch(e=>status(e.message));
