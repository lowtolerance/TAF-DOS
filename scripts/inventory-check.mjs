import {frames,reviewed} from '../test/pack-fixture.js';
import {createFrameReader} from '../src/enhancement.js';
import {hudCells} from './catalog-ui.mjs';
import {verifyGameTiers} from './game-tiers.mjs';

const read=createFrameReader(reviewed());
const checks=[[/WEAPON Sword/,/SLOT 1 Sword/],[/PICKUP Pistol/,/PACK 2\/4/],
  [/WEAPON Pistol/,/EQUIP Sword > Pistol/],[/SWAP Pistol \/ Sword/,/SLOT 2 Sword/],
  [/SWAP Sword > Orb/,/SLOT 2 Orb/]];
verifyGameTiers(frames.flatMap((f,i)=>{
  const panel=hudCells(read(f,i*100),40);
  return checks[i].map(re=>[f,panel,re]);
}));
