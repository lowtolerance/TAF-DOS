import test from 'node:test';
import assert from 'node:assert/strict';
import {beaconStatus,relaySettings,runRelayWorlds} from '../scripts/relay-world.mjs';
import {page} from '../scripts/catalog-ui.mjs';

test('D15 limits duration and player count, refuses any external world or address',async()=>{
  assert.deepEqual(relaySettings(),{worlds:2,players:2,seconds:30});
  for (const profile of [{players:1},{players:5},{seconds:3601},{worlds:0},{worlds:1.5},
    {players:9,worlds:1},{host:'localhost'},{directory:'world'},{seconds:NaN},{seconds:-1}])
    assert.throws(()=>relaySettings(profile),/worlds/);
  await assert.rejects(runRelayWorlds({}, {signal:AbortSignal.abort()}),{name:'AbortError'});
});

test('D15 checks room, node and hexadecimal progress using the actual CP437 cells',()=>{
  const view=page(80,25);
  assert.equal(beaconStatus(view,1,2,2),undefined);
  view.put(2,2,'WORLD 01  NODE 2 / 2');
  view.put(36,12,'READY   ');
  assert.equal(beaconStatus(view,1,2,2),0);
  view.put(36,12,'LAP 00FF');
  assert.equal(beaconStatus(view,1,2,2),255);
  assert.throws(()=>beaconStatus(view,2,2,2),/world/);
  assert.throws(()=>beaconStatus(view,1,1,2),/seat/);
  view.put(36,12,'FAIL 0F ');
  assert.throws(()=>beaconStatus(view,1,2,2),/FAIL 0F/);
});

test('four real VGA guests finish three or more IPX laps across two overlapping address spaces',
  {timeout:95000},async()=>{
    const report=await runRelayWorlds({seconds:0});
    assert.equal(report.networks.length,2);
    assert.ok(report.lapsPerWorld>=3);
    assert.equal(report.lapToAllScreensMs.samples,2*report.lapsPerWorld);
    assert.equal(report.ansi16.length,4);
    for(const seat of report.ansi16) assert.ok(seat.frames>report.lapsPerWorld && seat.bytes>0);
    for(const net of report.networks) assert.deepEqual(net,{nodes:0,packets:report.lapsPerWorld*2,
      delivered:report.lapsPerWorld*2,dropped:0,serialBytes:0});
  });

test('cancellation on a live guest screen releases the pending wait', {timeout:60000},async()=>{
  const ac=new AbortController();
  await assert.rejects(runRelayWorlds({worlds:1,seconds:30},{
    signal:ac.signal,onScreen:({lap})=>{if (lap===1) ac.abort(Error('end of probe'));}
  }),/end of probe/);
});
