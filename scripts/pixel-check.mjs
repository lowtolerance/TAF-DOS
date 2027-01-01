import {screen,sample} from '../test/pixel-fixture.js';
import {automaticProfile} from './designer/automatic.mjs';
import {learnPixels} from './designer/pixel-font.mjs';
import {describeFrame,validateEnhancement} from '../src/enhancement.js';
import {hudCells} from './catalog-ui.mjs';
import {verifyGameTiers} from './game-tiers.mjs';

const cases=[];
for(const fixed of [false,true]) {
  const {frame,box}=screen({fixed});
  const font=learnPixels(frame,{box,sample});
  const {frame:inventory}=screen({fixed,teach:false});
  const draft=automaticProfile([inventory],null,[font]);
  const profile=validateEnhancement(JSON.parse(JSON.stringify(draft.profile)));
  for(const width of [40,80]) {
    const panel=hudCells(describeFrame(inventory,profile),width);
    for(const re of [/ITEM 1 IRON RING/,/ITEM 2 GOLD/,/ITEM 3 OIL/])
      cases.push([inventory,panel,re]);
  }
}
verifyGameTiers(cases);
