import assert from 'node:assert/strict';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps,nearest16} from '@lowtolerance/taf/term/caps';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {paintDosCells} from '../src/dos-render.mjs';
import {verifyKitty} from './verify-kitty.mjs';

export function verifyGameTiers(samples) {
  for(const [name,caps] of [
    ['ANSI16',makeCaps('ansi')],['ANSI256',makeCaps('modern',{color:256})],
    ['Truecolor',makeCaps('modern')],
    ['Kitty',makeCaps('modern',{kittyGraphics:true,cellWidth:8,cellHeight:16})]
  ]) {
    const wire=new MemoryTransport({caps,cols:100,rows:52});
    const session=new TerminalSession(wire);
    const display=adaptiveDisplay(session,{request:'auto'});
    wire.take();
    function paint(frame) {
      session.screen.invalidate();
      paintDosCells(session.screen,frame,caps,nearest16);
      session.flush();
      const text=caps.decode(Buffer.concat(wire.take()));
      if(name==='ANSI16') {
        assert.equal(caps.encoding,'cp437');
        assert.doesNotMatch(text,/(?:38|48);[25];/);
      } else assert.match(text,name==='ANSI256'?/(?:38|48);5;/:/(?:38|48);2;/);
      return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g,'').replace(/\s+/g,' ');
    }
    try {
      for(const [f,panel,expected,textPattern] of samples) {
        if(caps.kittyGraphics && (f.font || f.indices)) verifyKitty(wire,display,f);
        else assert.match(paint(f),f.indices?/[▀▄█▌▐]/:textPattern??/New start|SCORE/);
        assert.match(paint(panel),expected);
      }
      console.log(name,samples.length,'frames and panels verified');
    } finally {display.release();session.close();}
  }
}
