import {emitKeypressEvents} from 'node:readline';
import {guestView,page,wireUpdate} from './catalog-ui.mjs';

const clamp=(n,low,high)=>Math.max(low,Math.min(high,n));
const arrows=new Map([['left',[-1,0]],['right',[1,0]],['up',[0,-1]],['down',[0,1]]]);
const zoomNames=['Fit','2x','4x','1:1'];

// One terminal cell can carry two vertical samples. Crop the guest raster
// before reducing it, so zoom reveals detail lost in the fitted overview.
function magnify(frame,cols,rows,view) {
  const scale=Math.max(frame.width/cols,frame.height/(2*rows));
  const step=view.zoom===3 ? 1 : Math.max(1,scale/(2**view.zoom));
  const width=Math.min(frame.width,Math.ceil(cols*step));
  const height=Math.min(frame.height,Math.ceil(2*rows*step));
  const x=clamp(Math.round(view.x-width/2),0,frame.width-width);
  const y=clamp(Math.round(view.y-height/2),0,frame.height-height);
  view.x=x+width/2;
  view.y=y+height/2;
  view.stepX=Math.ceil(width/3);
  view.stepY=Math.ceil(height/3);
  const rgba=new Uint8Array(width*height*4);
  for (let i=0;i<height;i++) {
    const offset=((y+i)*frame.width+x)*4;
    rgba.set(frame.rgba.subarray(offset,offset+4*width),i*width*4);
  }
  return {mode:'graphics',width,height,rgba,squarePixels:true};
}

export async function runWin31Terminal(start,{input=process.stdin,output=process.stdout}={}) {
  if (!input.isTTY || !output.isTTY || !input.setRawMode || input.destroyed || output.destroyed)
    throw Error('An interactive ANSI terminal is required');
  const raw=!!input.isRaw,flowing=input.readableFlowing;
  const signals=['SIGHUP','SIGINT','SIGTERM'];
  const view={zoom:0},pan={x:0,y:0,manual:false};
  let guest,latest,previous,stopped,closed=false,alt=false,mouse=false,drag=false;
  const cols=()=>clamp(output.columns||80,1,240);
  const rows=()=>clamp(output.rows||25,1,100);
  const small=()=>cols()<40 || rows()<14;
  function stop() {
    if (stopped || closed) return;
    stopped=Error('Guest interrupted. Check the last saved disk before continuing.');
    guest?.releaseInput();
    guest?.kill();
  }
  function hint() {
    if (alt) return ' Alt + next key   F8 Alt alone   F12 Stop';
    if (mouse) return ' F11 Keys  Arrows Move  Enter Click  R Right  D '+(drag?'Release':'Drag')+'  Shift Fine  F12 Stop';
    const mode=latest?.mode==='graphics'?' '+zoomNames[view.zoom]+'  F9 Zoom':' DOS';
    return mode+'  F11 Mouse  F12 Stop  Alt+Arrows Pan  F8 Alt';
  }
  function draw() {
    if (closed || stopped || output.destroyed || output.writableNeedDrain) return;
    const w=cols(),h=rows(),screen=page(w,h);
    if (small()) screen.put(0,0,'Resize to 40x14 or press F12 to stop',14);
    else {
      if (latest) {
        const frame=latest.mode==='graphics' && view.zoom ? magnify(latest,w,h-1,view) : latest;
        const rendered=guestView(frame,w,h-1,pan);
        rendered.data.copy(screen.data);
        screen.cursor=rendered.cursor;
      } else screen.put(1,1,'Starting FreeDOS...',14);
      screen.bar(h-1,hint(),15,drag?1:4);
    }
    const delta=wireUpdate(screen,previous);
    if (delta) output.write(delta);
    previous=screen;
  }
  function frame(f) {
    if (latest?.mode!==f.mode || latest.width!==f.width || latest.height!==f.height) {
      Object.assign(view,{zoom:0,x:f.width/2,y:f.height/2});
      pan.manual=false;
    }
    latest=f;
    draw();
  }
  function resize() {
    previous=undefined;
    if (small()) {
      guest?.releaseInput();
      mouse=alt=drag=false;
    }
    draw();
  }
  function key(text,k) {
    if (closed || stopped) return;
    const {name}=k;
    if (name==='f12' || k.sequence==='\x1d') return stop();
    if (!guest || small()) return;
    if (name==='f11') {
      guest.releaseInput();
      mouse=!mouse;
      drag=alt=false;
      return draw();
    }
    if (name==='f8') {
      if (alt) guest.key('alt');
      alt=!alt;
      return draw();
    }
    if (name==='f9' && latest?.mode==='graphics') {
      view.zoom=(view.zoom+1)%zoomNames.length;
      if (!view.zoom) {view.x=latest.width/2;view.y=latest.height/2;}
      return draw();
    }
    const delta=arrows.get(name);
    if (k.meta && delta && latest) {
      if (latest.mode==='text') {
        pan.manual=true;
        pan.x+=delta[0]*10;
        pan.y+=delta[1]*5;
      } else if (view.zoom) {
        view.x+=delta[0]*view.stepX;
        view.y+=delta[1]*view.stepY;
      }
      return draw();
    }
    if (mouse && !alt && !k.meta) {
      if (delta) {
        const amount=k.shift?1:k.ctrl?48:12;
        return guest.pointer({dx:amount*delta[0],dy:amount*delta[1],left:drag});
      }
      if (name==='d') {
        drag=!drag;
        guest.pointer({left:drag});
        return draw();
      }
      if (name==='return' || name==='enter' || name==='r') {
        if (!drag) guest.pointer(name==='r'?{right:true}:{left:true});
        guest.pointer({});
        drag=false;
        return draw();
      }
    }
    pan.manual=false;
    const code=/^[ -~]$/.test(text)?text:name;
    if (!code) return;
    guest.key(code,{alt:alt || (!!k.meta && name!=='escape'),ctrl:!!k.ctrl,shift:!!k.shift});
    if (alt) {alt=false;draw();}
  }
  try {
    for (const signal of signals) process.on(signal,stop);
    input.on('end',stop).on('close',stop).on('error',stop);
    output.on('error',stop).on('close',stop).on('resize',resize).on('drain',draw);
    emitKeypressEvents(input);
    input.setRawMode(true);
    output.write('\x1b[?1049h\x1b[?7l\x1b[?25l');
    draw();
    guest=start(frame);
    input.on('keypress',key).resume();
    const error=await guest.done;
    if (stopped) throw stopped;
    if (error) throw Error(error);
  } finally {
    closed=true;
    for (const signal of signals) process.off(signal,stop);
    input.off('end',stop).off('close',stop).off('error',stop).off('keypress',key);
    output.off('error',stop).off('close',stop).off('resize',resize).off('drain',draw);
    if (!stopped) guest?.releaseInput();
    if (!flowing) input.pause();
    if (!input.destroyed) input.setRawMode(raw);
    if (!output.destroyed) output.write('\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l');
  }
}
