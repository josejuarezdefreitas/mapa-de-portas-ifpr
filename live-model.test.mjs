import test from 'node:test';
import assert from 'node:assert/strict';
import {livePort,collectionStats,validSnapshot,acceptBridgeMessage,MAP_ORIGIN,COLLECTOR_ORIGIN} from './live-model.js';
const now=1795790000000,peer={},session='a'.repeat(32);
const snapshot={observedAt:now,switches:[{ip:'10.0.0.2',status:'ok',ports:{1:{number:1,observedAt:now,link:'up',macs:['aabbccddeeff']},2:{number:2,observedAt:now,link:'down',macs:[]}}},{ip:'10.0.0.3',status:'unconfigured',ports:{}}]};
test('matches by management IP and physical port, not by display name',()=>{
  assert.equal(livePort(snapshot,'10.0.0.2',1,now).link,'up');assert.equal(livePort(snapshot,'10.0.0.3',1,now),null);
});
test('stale collection cannot keep a port green even with a newer port timestamp',()=>{
  assert.equal(livePort({...snapshot,observedAt:now-91000},'10.0.0.2',1,now).link,'stale');
});
test('future and missing timestamps cannot be displayed as current',()=>{
  const s=structuredClone(snapshot);s.switches[0].ports[1].observedAt=now+10000;assert.equal(livePort(s,'10.0.0.2',1,now).link,'stale');
  delete s.switches[0].ports[1].observedAt;assert.equal(livePort(s,'10.0.0.2',1,now).link,'stale');
});
test('totals separate configured, responding, physical ports and link up',()=>{
  assert.deepEqual(collectionStats(snapshot,now),{fresh:true,total:2,active:1,ports:2,up:1});
  assert.equal(collectionStats(snapshot,now+91000).active,0);
});
test('malformed and oversized collections are refused',()=>{
  assert.equal(validSnapshot(null),false);assert.equal(validSnapshot({observedAt:0,switches:[]}),false);
  assert.equal(validSnapshot({...snapshot,switches:Array(65).fill(snapshot.switches[0])}),false);
  assert.equal(validSnapshot({...snapshot,switches:[{ip:'x',status:'ok',ports:[]}]}),false);
});
test('only exact origin, opener and nonce receive a private session',()=>{
  const event={source:peer,origin:MAP_ORIGIN,data:{session}};
  assert.equal(acceptBridgeMessage(event,peer,session,MAP_ORIGIN),true);
  assert.equal(acceptBridgeMessage({...event,origin:'https://evil.example'},peer,session,MAP_ORIGIN),false);
  assert.equal(acceptBridgeMessage({...event,source:{}},peer,session,MAP_ORIGIN),false);
  assert.equal(acceptBridgeMessage({...event,data:{session:'b'.repeat(32)}},peer,session,MAP_ORIGIN),false);
  assert.equal(acceptBridgeMessage(event,null,session,MAP_ORIGIN),false);
});
test('public client refuses other localhost ports and other collector windows',()=>{
  assert.equal(acceptBridgeMessage({source:peer,origin:'http://127.0.0.1:8796',data:{session}},peer,session,COLLECTOR_ORIGIN),false);
  assert.equal(acceptBridgeMessage({source:{},origin:COLLECTOR_ORIGIN,data:{session}},peer,session,COLLECTOR_ORIGIN),false);
});
