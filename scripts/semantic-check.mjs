import {menuFrame} from '../test/menu-fixture.js';
import {automaticProfile} from './designer/automatic.mjs';
import {describeFrame} from '../src/enhancement.js';
import {hudCells} from './catalog-ui.mjs';
import {verifyGameTiers} from './game-tiers.mjs';
const f=menuFrame(),{profile}=automaticProfile([f]);
const view=describeFrame(f,profile);
verifyGameTiers([40,80].flatMap(cols=>[/MAIN MENU/,/LOAD GAME/,/PRESS ENTER/]
  .map(re=>[f,hudCells(view,cols),re])));
