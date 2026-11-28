import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extract,validateSnapshot} from './fetch-results.mjs';
const names=JSON.parse(readFileSync(new URL('../data/districts.json',import.meta.url))).districts.map(d=>d.name);
function fixture({active=false,called=false,invalid=false}={}){
 const electorates=names.map((name,i)=>({name,code:'TEST'+i,counted:active&&i===0?'10':'0',totalVotes:active&&i===0?1000:0,isFinalResult:false,isDoubtful:!(called&&i===0),leadingCandidate:active&&i===0?{name:'Test Candidate',party:{code:'ALP'}}:null,holdingParty:{code:'LIB'},predicted:{pct:99},swingDial:[]}));
 return '<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({meta:{electionCode:'VIC26'},components:[{results:{electorates:invalid?electorates.slice(0,87):electorates}},{results:{totalSeats:88,counted:active?'0.1':'0',inDoubt:called?87:88,updated:'2026-11-28T19:00:00+11:00',results:[{code:'ALP',seats:called?1:0},{code:'L/NP',seats:0},{code:'GRN',seats:0},{code:'ONP',seats:0},{code:'OTH',seats:0}]}}]})+'</script>';
}
test('zero snapshot is awaiting results, not live',()=>{const r=extract(fixture());assert.equal(r.status,'awaiting-results');assert.equal(r.districts.length,88);assert.equal(r.seats_called,0);assert.equal(r.primary_vote_pct.LAB,undefined);});
test('a primary vote lead does not become a seat win',()=>{const r=extract(fixture({active:true}));assert.equal(r.seats_called,0);assert.equal(r.districts[0].leader_2026,'LAB');assert.equal(r.districts[0].status,'counting');assert.equal(r.districts[0].predicted,undefined);});
test('source calls stay distinct from final declarations',()=>{const r=extract(fixture({active:true,called:true}));assert.equal(r.seats.LAB,1);assert.equal(r.seats_called,1);assert.equal(r.districts[0].status,'called');});
test('rejects partial snapshots and non-results HTML',()=>{assert.throws(()=>extract(fixture({invalid:true})));assert.throws(()=>extract('<html>Unavailable</html>'));});
test('retains a last good live snapshot when stale or reset data arrives',()=>{const r=extract(fixture({active:true}));assert.throws(()=>validateSnapshot(r,{status:'live',last_updated:'2026-11-29T00:00:00Z'}));assert.throws(()=>validateSnapshot(extract(fixture()),{status:'live',last_updated:'2026-11-28T00:00:00Z'}));});
