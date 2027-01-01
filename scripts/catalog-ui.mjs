import {hudRows} from '../src/hud.js';
import {contrastFrame,focusFrame} from '../src/enhancement.js';
// Local ANSI 16 browser. Only the host emits terminal commands. Guest pixels,
// CP437 bytes and catalog text are always rendered through bounded cells.
import {emitKeypressEvents} from 'node:readline';
import {paintDosCells} from '../src/dos-render.mjs';
import {glyphs} from './console-tty.js';

const clean=s=>String(s).replace(/[^ -~]/g,'?');
const clip=(s,w)=>s.length<=w ? s : s.slice(0,w-3)+'...';
const palette=[0x000000,0xaa0000,0x00aa00,0xaa5500,0x0000aa,0xaa00aa,0x00aaaa,0xaaaaaa,
  0x555555,0xff5555,0x55ff55,0xffff55,0x5555ff,0xff55ff,0x55ffff,0xffffff];
function nearest(c) {
  if (c>=0 && c<16) return c;
  let best=Infinity, index=0;
  for (let i=0;i<16;i++) {
    const p=palette[i];
    const d=((c>>16&255)-(p>>16))**2+((c>>8&255)-(p>>8&255))**2+((c&255)-(p&255))**2;
    if (d<best) {best=d;index=i;}
  }
  return index;
}

// Interleaved CP437 character and ANSI palette indices. Shared by the sample
// application's DOS screens and the host-side catalog.
const code=new Map(glyphs.map((ch,i)=>[ch,i]));
code.set(' ',32);
export function page(cols,rows) {
  const data=Buffer.alloc(2*cols*rows,Buffer.from([32,7]));
  function put(x,y,text,fg=7,bg=0) {
    if (y<0 || y>=rows) return;
    for (const ch of text) {
      if (x>=cols) break;
      if (x>=0) {
        const i=(y*cols+x)*2;
        data[i]=code.get(ch)??63;
        data[i+1]=fg+16*bg;
      }
      x++;
    }
  }
  function bar(y,text,fg,bg) {put(0,y,text.padEnd(cols),fg,bg);}
  return {cols,rows,data,put,bar,cursor:''};
}

// Half-block twilight, a harbor breakwater, lantern, packet ferry and
// stepped reflections. Keep all backgrounds in the low eight colors.
export function harbor(screen,y,rows) {
  const w=screen.cols, h=2*rows, sea=Math.floor(h*.7);
  const sky=Array.from({length:h},(_,j)=>new Uint8Array(w).fill(
    j>=sea ? 4 : j<sea*.22 ? 0 : j<sea*.63 ? 4 : 5));
  const span=(x,j,n,c)=>{if (sky[j]) sky[j].fill(c,Math.max(x,0),Math.min(w,Math.max(0,x+n)));};
  const sun=Math.round(w*.34), r=Math.floor(h*.21);
  for (let j=-r;j<=r;j++) {
    const reach=Math.round(Math.sqrt(r*r-j*j));
    span(sun-reach,sea-r+j-1,2*reach+1,j<0?11:9);
  }
  for (let j=sea;j<h;j++) {
    const n=1+((j*3+2)%5)+(j%3);
    span(sun-n-1,j,n*2,j%2?9:3);
    span((13*j+4)%w,j,4,(j%2)?6:5);
    span((7*j)%w,j,3,6);
  }
  for (let x=0;x<w;x++) {
    const hill=Math.round((1+Math.sin(x*.28)+.7*Math.sin(1.4+x*.47))*h*.07);
    for (let j=sea-hill;j<sea;j++) span(x,j,1,j===sea-hill ? 1 : 0);
  }
  const boat=Math.floor(w*.6), lamp=w-9;
  span(boat-3,sea-5,1,7);
  span(boat-4,sea-4,6,7);
  span(boat-4,sea-3,9,15);
  for (let i=-3;i<5;i+=2) span(boat+i,sea-3,1,4);
  span(boat-6,sea-2,14,9);
  span(boat-5,sea-1,12,0);
  span(boat-5,sea,13,6);
  for (let j=sea-4;j<sea;j++) span(lamp-1,j,3,j%3?7:1);
  span(lamp-2,sea-5,5,0);
  span(lamp-1,sea-6,3,11);
  span(lamp-2,sea-7,5,1);
  span(lamp-5,sea,14,0);
  span(lamp-3,sea+1,13,0);
  for (let x=0;x<w;x++) for (let j=0;j<rows;j++) {
    const a=sky[2*j][x], b=sky[2*j+1][x];
    if (a===b) screen.put(x,j+y,'█',a);
    else if (b<8) screen.put(x,j+y,'▀',a,b);
    else if (a<8) screen.put(x,j+y,'▄',b,a);
    else screen.put(x,j+y,'█',b);
  }
  for (let x=2;x<w-1;x+=11) if (sky[0][x]===0)
    screen.put(x,y,x%3?'·':'∙',x%2?15:7);
}

const sgr=Array.from({length:256},(_,attr)=>{
  const fg=attr&15, bg=attr>>4;
  return '\x1b['+(fg<8?30+fg:82+fg)+';'+(bg<8?40+bg:92+bg)+'m';
});

function span(data,start,end,ink=-1) {
  let text='';
  for(let i=start;i<end;i+=2) {
    const attr=data[i+1];
    if (ink!==attr) {ink=attr;text+=sgr[ink];}
    text+=glyphs[data[i]];
  }
  return text;
}

function wire({data,cols,rows}) {
  return Array.from({length:rows},(_,y)=>span(data,2*y*cols,2*(y+1)*cols));
}

// Compare CP437 cells and attributes together. A glyph occupies one column
// even if its UTF-8 representation takes several bytes. Bridge small gaps
// only when that costs less than moving to the next changed run.
export function wireUpdate({data,cols,rows,cursor},previous) {
  const old=previous?.cols===cols && previous.rows===rows ? previous.data : null;
  let updates=old?'':'\x1b[0m\x1b[2J';
  for(let y=0;y<rows;y++) {
    const base=2*y*cols,end=base+2*cols;
    let from=base;
    while(from<end) {
      let start=from;
      while(old && start<end && data[start]===old[start] && data[start+1]===old[start+1]) start+=2;
      if (start===end) break;
      let stop=start+2;
      while(stop<end && (!old || data[stop]!==old[stop] || data[stop+1]!==old[stop+1])) stop+=2;
      const attr=data[start+1],ink=from===base?-1:data[from-1];
      let move='\x1b['+(y+1)+';'+(1+(start-base)/2)+'H'+(attr===ink?'':sgr[attr]);
      if (from>base && start-from<move.length*2) {
        const gap=span(data,from,start,ink)+(data[start-1]===attr?'':sgr[attr]);
        if (Buffer.byteLength(gap)<move.length) move=gap;
      }
      updates+=move+span(data,start,stop,attr);
      from=stop;
    }
  }
  return updates || cursor!==previous?.cursor ? '\x1b[?25l'+updates+'\x1b[0m'+cursor : '';
}

export function readerPage(view,cols,rows,scroll=0) {
  const screen=page(cols,rows);
  const lines=[...(view.hud??[]).map(a=>a.label+" "+a.value),...view.lines,...view.actions.map(a=>'['+a.key+'] '+a.label)];
  const body=[view.title,view.description,...lines].flatMap((line,i)=>
    wrap(line,Math.max(1,cols-2)).map(part=>[part,i===0?11:i===1?14:i<2+view.lines.length?15:10]));
  const room=Math.max(1,rows-2), start=Math.min(scroll,Math.max(0,body.length-room));
  screen.bar(0,' TAF-DOS / Reader',15,4);
  body.slice(start,start+room).forEach(([part,c],i)=>screen.put(1,i+1,part,c));
  screen.bar(rows-1,' F9 Original   PgUp/Dn   '+(start+1)+'/'+body.length,15,4);
  screen.start=start;
  return screen;
}

export function hudPage(view,cols) {
  const lines=hudRows(view,cols);
  if (!lines.length) return null;
  const panel=page(cols,lines.length);
  lines.forEach((line,i)=>{
    panel.bar(i,'',15,4);
    for(const run of line) panel.put(run.x,i,run.text,run.fg,run.bg);
  });
  return panel;
}

function guestView(frame,cols,rows,pan,hud) {
  const panel=hudPage(hud,cols);
  if (panel && rows>=panel.rows+6) {
    const main=guestView(frame,cols,rows-panel.rows,pan);
    return {cols,rows,cursor:main.cursor,data:Buffer.concat([main.data,panel.data])};
  }
  // Show the cursor by default. On terminals smaller than a DOS text
  // screen, allow manual panning until the next guest key.
  const text=frame.mode==='text';
  const w=text ? Math.max(cols,frame.width) : cols;
  const h=text ? Math.max(rows,frame.height) : rows;
  pan.x=text ? Math.max(0,Math.min(w-cols,pan.manual?pan.x:frame.cursor.col-cols+1)) : 0;
  pan.y=text ? Math.max(0,Math.min(h-rows,pan.manual?pan.y:frame.cursor.row-rows+1)) : 0;
  const view=page(cols,rows);
  const colors=new Map();
  function index(c) {
    if (!colors.has(c)) colors.set(c,nearest(c));
    return colors.get(c);
  }
  paintDosCells({cols:w,rows:h,clear(){},hideCursor(){},
    showCursor(x,y){
      x-=pan.x;
      y-=pan.y;
      if (x>=0 && x<cols && y>=0 && y<rows) view.cursor='\x1b['+(y+1)+';'+(x+1)+'H\x1b[?25h';
    },
    set(x,y,ch,fg,bg){view.put(x-pan.x,y-pan.y,ch,index(fg),index(bg));}
  },frame,{color:16},nearest);
  return view;
}

function wrap(s,w) {
  const lines=[];
  while (s.length>w) {
    const i=s.lastIndexOf(' ',w);
    lines.push(s.slice(0,i>0?i:w));
    s=s.slice(i>0?i:w).trimStart();
  }
  lines.push(s);
  return lines;
}
const hostOnly=m=>m.display!=='vga' || m.storage!=='scratch';
const hints=m=>[m.display.toUpperCase(),m.storage,m.xms?'XMS':'',m.fossil?'FOSSIL':''].filter(Boolean).join(' / ');
const access=m=>'Requests  '+(m.grants.join(', ')||'none');
function info(item) {
  const m=item.manifest;
  return [m.title+'   v'+m.version,'By '+m.author,m.description,m.id,
    'Profile   '+hints(m),access(m),'Program   '+m.entry,
    item.files.length+(item.files.length===1?' file':' files')+' / '+item.size+' bytes','SHA-256   '+item.sha256,
    ...(m.enhancement?['F8 HUD / F9 Reader / F10 Focus where available']:[])];
}

function catalogView(state,cols,rows) {
  const {items,query,editing,detail,notice,selected,scroll}=state;
  const view=page(cols,rows), {bar,put}=view;
  const item=items[selected],m=item?.manifest;
  if (cols<40 || rows<14) {
    put(0,0,'Resize to 40x14',11);
    put(0,1,'Q quits');
    return view;
  }
  const title=' TAF-DOS   /   '+(detail?'PACKAGE':'CATALOG');
  bar(0,title,15,4);
  const count=detail?' DETAILS ':items.length+(query?' FOUND ':' INSTALLED ');
  put(cols-count.length,0,count,0,6);
  if (detail) {
    const lines=info(item).flatMap((line,i)=>wrap(clean(line),cols-4).map(s=>[s,[11,14,15,8,10,11,7,7,8][i]]));
    const space=rows-4;
    state.maxScroll=Math.max(0,lines.length-space);
    state.scroll=Math.min(scroll,state.maxScroll);
    lines.slice(state.scroll,state.scroll+space).forEach(([line,c],i)=>put(2,i+2,line,c));
    if (state.maxScroll) put(cols-2,1,state.scroll<state.maxScroll?'↓':'↑',14);
    put(1,rows-2,clip(notice || (hostOnly(m)?'Requires a host session':'No grants / Alt+arrows pan / F12 stop'),cols-2),11);
    bar(rows-1,(hostOnly(m)?'':' Enter Run ')+' Esc Back  ↑↓ Scroll  Q Quit',15,4);
    return view;
  }
  const wide=cols>=68, sky=rows>=22 ? Math.min(9,rows-15) : Math.max(0,rows-17);
  if (sky>=5) harbor(view,1,sky);
  const search=sky>=5?sky+1:2;
  bar(search,' / '+clip(query||(!editing?'Search installed apps':''),cols-6)+(editing?'_':''),editing?0:15,editing?7:6);
  const top=search+2, available=rows-top-2;
  const split=wide ? Math.floor(cols*.43) : cols;
  const start=Math.floor(selected/available)*available;
  if (!item) put(2,top,query?'No matches. Esc clears search.':'Catalog is empty.',11);
  items.slice(start,start+available).forEach(({manifest},i)=>{
    const chosen=start+i===selected;
    const name=(chosen?' ► ':'   ')+clip(manifest.title,split-5);
    put(0,top+i,name.padEnd(split-1),chosen?15:7,chosen?4:0);
  });
  if (wide && item) {
    for (let y=top;y<rows-2;y++) put(split,y,'│',8);
    const width=cols-split-4;
    const lines=[['v'+m.version+'  /  '+m.author,11],[hints(m),14],['',7],
      ...wrap(m.description,width).map(line=>[line,15])];
    lines.slice(0,available).forEach(([s,c],i)=>put(split+2,top+i,clip(clean(s),width),c));
  }
  put(1,rows-2,clip(notice || (item?(selected+1)+'/'+items.length+'  '+item.manifest.id+'  v'+m.version+(m.enhancement?'  F9 Reader':'' ) :''),cols-2),14);
  bar(rows-1,editing?' Enter Keep search   Esc Clear':' ↑↓ Pick  Enter Details  / Find  Q Quit',15,4);
  return view;
}

export async function browseCatalog(catalog,{input=process.stdin,output=process.stdout,
  plain=!input.isTTY || !output.isTTY || !!process.env.NO_COLOR || process.env.TERM==='dumb'}={}) {
  const state={items:[],selected:0,scroll:0,maxScroll:0,detail:false,query:'',editing:false,notice:''};
  const pan={manual:false,x:0,y:0};
  let all=catalog.list();
  if (plain) {
    output.write('TAF-DOS / INSTALLED\n'+(all.length ? all.map(app=>info(app).map(clean).join('\n')).join('\n\n') : 'Catalog is empty.')+'\n');
    return;
  }
  function filter() {
    const q=state.query.toLowerCase();
    state.items=all.filter(({manifest:m})=>[m.title,m.author,m.id,m.description].some(s=>s.toLowerCase().includes(q)));
    state.selected=0;
  }
  filter();
  const {promise:closed,resolve:finish}=Promise.withResolvers();
  const signals=['SIGHUP','SIGTERM','SIGINT'];
  let expiry;
  let guest,latest,previous,closing=false,view,hideHud=false,reader=false,focus=false,scroll=0;
  const wasRaw=input.isRaw;
  function stop() { closing=true;guest?.kill();finish(); }
  function draw() {
    if (closing || output.destroyed || output.writableNeedDrain) return;
    const cols=Math.max(1,Math.min(output.columns||80,160));
    const rows=Math.max(1,Math.min(output.rows||25,60));
    const frame=!guest || !latest ? catalogView(state,cols,rows) :
      reader && view ? readerPage(view,cols,rows,scroll) :
      guestView(focus ? contrastFrame(focusFrame(latest,view),view) : latest,cols,rows,pan,hideHud?null:view);
    if (frame.start!==undefined) scroll=frame.start;
    const updates=wireUpdate(frame,previous);
    if (updates) output.write(updates);
    previous=frame;
  }
  function expireHud() {
    clearTimeout(expiry);
    if(!view?.hud) return;
    const now=performance.now();
    view.hud=view.hud.filter(r=>!r.temporal || r.expires>now);
    const next=Math.min(...view.hud.filter(r=>r.temporal).map(r=>r.expires));
    if(Number.isFinite(next)) expiry=setTimeout(()=>{expireHud();draw();},Math.ceil(next-now));
  }
  function reset(notice) {
    clearTimeout(expiry);
    guest=latest=view=null;
    hideHud=reader=focus=false;scroll=0;
    pan.manual=false;
    state.notice=notice;
    try {all=catalog.list();} catch {all=[];state.notice='Catalog unavailable';}
    const id=state.items[state.selected]?.manifest.id;
    filter();
    state.selected=Math.max(0,state.items.findIndex(row=>row.manifest.id===id));
    state.detail=false;
    draw();
  }
  function launch(item) {
    if (hostOnly(item.manifest)) return;
    state.notice='Starting FreeDOS...  F12 stops the guest';
    draw();
    try {
      guest=catalog.launch(item.manifest.id,{expected:item.sha256,onFrame:(f,next)=>{
        if (view?.title!==next?.title) scroll=0;
        view=next;
        expireHud();
        latest=f;
        draw();
      }});
    } catch {
      reset('Launch blocked. Check the package.');
      return;
    }
    const timer=setTimeout(()=>guest.kill(),10*60*1000);
    guest.done.then(error=>{clearTimeout(timer);reset(error?'Guest stopped':'Returned from FreeDOS');},
      ()=>{clearTimeout(timer);reset('Guest stopped');});
  }
  function key(text,k) {
    if (closing) return;
    if (k.ctrl && k.name==='c') return stop();
    if (guest) {
      if (view?.hud?.length && k.name==='f8') {hideHud=!hideHud;reader=false;return draw();}
      if (view && k.name==='f9') {reader=!reader;focus=false;scroll=0;return draw();}
      if ((view?.focus || view?.colors.length) && k.name==='f10') {focus=!focus;reader=false;return draw();}
      if (view && reader && ['pageup','pagedown'].includes(k.name)) {
        scroll=Math.max(0,scroll+(k.name==='pageup'?-1:1)*Math.max(1,(output.rows||25)-3));
        return draw();
      }
      if (k.name==='f12' || k.sequence==='\x1d') return guest.kill();
      if (k.meta && latest?.mode==='text' && ['up','down','left','right'].includes(k.name) &&
          (latest.width>output.columns || latest.height>output.rows-(!hideHud?hudRows(view,output.columns).length:0))) {
        pan.manual=true;
        pan.x+=k.name==='left'?-10:k.name==='right'?10:0;
        pan.y+=k.name==='up'?-5:k.name==='down'?5:0;
        return draw();
      }
      pan.manual=false;
      return guest.key(/^[ -~]$/.test(text)?text:k.name,{ctrl:k.ctrl,shift:k.shift,alt:k.meta && k.name!=='escape'});
    }
    const name=k.name, letter=text?.toLowerCase();
    state.notice='';
    const rows=output.rows||25;
    const step=name==='pageup'||name==='pagedown'?Math.max(1,rows-6):1;
    const delta=['up','pageup'].includes(name)?-step:['down','pagedown'].includes(name)?step:0;
    if (state.editing) {
      if (name==='escape') {state.editing=false;state.query='';}
      else if (name==='return') state.editing=false;
      else if (name==='backspace') state.query=state.query.slice(0,-1);
      else if (/^[ -~]$/.test(text) && state.query.length<60) state.query+=text;
      filter();
    } else if (letter==='q') return stop();
    else if ((output.columns||80)<40 || rows<14) return;
    else if (state.detail) {
      if (name==='escape') state.detail=false;
      else if (name==='return') return launch(state.items[state.selected]);
      else state.scroll=Math.max(0,Math.min(state.maxScroll,state.scroll+delta));
    } else if (letter==='/') {
      state.editing=true;state.query='';filter();
    } else if (name==='escape') {state.query='';filter();}
    else if (name==='return' && state.items.length) {state.detail=true;state.scroll=0;}
    else {
      const end=state.items.length-1;
      const next=name==='home'?0:name==='end'?end:state.selected+delta;
      state.selected=Math.max(0,Math.min(end,next));
    }
    draw();
  }
  try {
    for (const signal of signals) process.on(signal,stop);
    input.once('end',stop).once('error',stop);
    output.once('error',stop).on('resize',draw).on('drain',draw);
    emitKeypressEvents(input);
    input.setRawMode(true).on('keypress',key).resume();
    output.write('\x1b[?1049h\x1b[?7l\x1b[?25l');
    draw();
    await closed;
  } finally {
    clearTimeout(expiry);
    closing=true;
    for (const signal of signals) process.off(signal,stop);
    input.off('end',stop).off('error',stop).off('keypress',key).pause();
    output.off('error',stop).off('resize',draw).off('drain',draw);
    if (!input.destroyed) input.setRawMode(!!wasRaw);
    if (!output.destroyed) output.write('\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l');
    if (guest) {guest.kill();await guest.done;}
  }
}

export {guestView,wire};

// Convert the ANSI-first reader into native cells for an adaptive TAF host.
// Always present this as text, even when a bitmap transport is available.
export function readerCells(view,cols,rows,scroll=0) {
  return pageCells(readerPage(view,cols,rows,scroll));
}

export function hudCells(view,cols) {
  const panel=hudPage(view,cols);
  return panel && pageCells(panel);
}

function pageCells({cols,rows,data}) {
  const n=cols*rows, bytes=Buffer.alloc(n),fg=new Uint32Array(n),bg=new Uint32Array(n);
  for (let i=0;i<n;i++) {
    bytes[i]=data[2*i];
    fg[i]=palette[data[2*i+1]&15];
    bg[i]=palette[data[2*i+1]>>4];
  }
  return {mode:'text',width:cols,height:rows,bytes,fg,bg,flags:Buffer.alloc(n),
    cursor:{visible:false,row:0,col:0}};
}
