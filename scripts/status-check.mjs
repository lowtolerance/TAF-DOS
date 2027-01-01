import {statusFrame} from '../test/status-fixture.js';
import {verifyGameTiers} from './game-tiers.mjs';
import {automaticProfile} from './designer/automatic.mjs';
import {describeFrame} from '../src/enhancement.js';
import {hudCells} from './catalog-ui.mjs';
const high=statusFrame(),low=statusFrame(true);
const {profile}=automaticProfile([high,low]);
const cases=[];
for(const [f,checks] of [
  [high,[/HP 3\b/,/AMMO 5\b/,/PACK 2\/4/,/HP 75%/,/LEVEL 75%/]],
  [low,[/HP 1\b/,/AMMO 2\b/,/PACK 1\/4/,/HP 25%/,/LEVEL 25%/]]
]) for(const re of checks) cases.push([f,hudCells(describeFrame(f,profile),80),re]);
verifyGameTiers(cases);
