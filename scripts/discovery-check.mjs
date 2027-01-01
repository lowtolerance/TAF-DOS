import {listFrame,customList,customSheet} from '../test/discovery-fixture.js';
import {automaticProfile} from './designer/automatic.mjs';
import {localFonts} from './designer/atlas.mjs';
import {describeFrame} from '../src/enhancement.js';
import {hudCells} from './catalog-ui.mjs';
import {verifyGameTiers} from './game-tiers.mjs';

const cases=[];
for(const f of [listFrame(),listFrame({x:47,y:26,step:30,size:16}),customList()]) {
  const {profile}=automaticProfile([f],undefined,localFonts([customSheet()]));
  const view=describeFrame(f,profile);
  for(const re of [/ITEM 1 SWORD/,/ITEM 2 POTION/,/ITEM 3 KEY/])
    cases.push([f,hudCells(view,40),re]);
}
verifyGameTiers(cases);
