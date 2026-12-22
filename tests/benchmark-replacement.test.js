'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const app=fs.readFileSync(require.resolve('../js/app.js'),'utf8');
const ob=fs.readFileSync(require.resolve('../js/onboarding-v2.js'),'utf8');
const values=new Map(),history=[],syncs=[];
const c={console,Date,Number,Math,JSON,localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},DB:{syncKey:k=>syncs.push(k),flushKey:()=>{}},_zoneEntryMaterialDiff:()=>true,_appendZoneHistoryAt:(...v)=>history.push(v),_formatSeconds:s=>Math.floor(s/60)+':'+String(Math.round(s%60)).padStart(2,'0')};
vm.createContext(c);
c.window=c;for(const f of ['triathlon-rules','triathlon-engine','ironz-zones'])vm.runInContext(fs.readFileSync(require.resolve('../js/'+f+'.js'),'utf8'),c); // IronZ zones
const db=fs.readFileSync(require.resolve('../js/db.js'),'utf8');
const clearStart=db.indexOf('  function invalidateLegacyRunningZones()');
vm.runInContext(db.slice(clearStart,db.indexOf('  // ── Public API',clearStart)), Object.assign(c,{syncKey:k=>syncs.push(k)}));
c.DB.invalidateLegacyRunningZones=c.invalidateLegacyRunningZones;
function load(source,start,end){vm.runInContext(source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start))),c);}
load(app,'const ZONE_CONFIG =','// ── Storage');
load(app,'function saveTrainingZonesData(','// Returns true if');
load(app,'function computeRunningZones(','function selectZonesSport(');
load(ob,'  function _persistThresholdsToZones(','  function _testMeForEverythingAndContinue(');
values.set('trainingZones',JSON.stringify({running:{referenceDist:'5K',referenceTime:'18:00',vdot:60,zones:{old:true}},swimming:{referenceDist:'400m',referenceTime:'5:30',tPaceSec:82.5,zones:{old:true}},strength:{squat:{weight:200},bench:{weight:150},deadlift:{weight:250}},biking:{ftp:220}}));
c._persistThresholdsToZones({run:{mode:'known',method:'race',raceDist:'5k',raceTime:'22:00'},swim:{mode:'known',method:'pace',cssPace:'110.5'},strength:{mode:'known',bench:'135'}});
let z=JSON.parse(values.get('trainingZones'));
assert.strictEqual(z.running.referenceTime,'22:00');assert.strictEqual(z.running.vdot,c.computeRunningZones(5000,1320).vdot);assert(!z.running.zones.old);
assert.strictEqual(z.swimming.cssPace,110.5);assert.strictEqual(z.swimming.tPaceSec,110.5);assert(!z.swimming.referenceTime);assert(!z.swimming.zones.old);
assert.strictEqual(z.strength.bench.weight,135);assert(!z.strength.squat);assert(!z.strength.deadlift);assert.strictEqual(z.biking.ftp,220);
c._persistThresholdsToZones({strength:{mode:'test'}});z=JSON.parse(values.get('trainingZones'));assert(!z.strength);assert.strictEqual(JSON.parse(values.get('profile')).strengthThresholdUpdatedAt,null);
assert(history.length>=4);assert(syncs.includes('trainingZones'));
values.set('runningZones',JSON.stringify({vdot:70,zones:{old:true}}));
c._persistThresholdsToZones({run:{mode:'test'}});
load(app,'function loadTrainingZones(','function saveTrainingZonesData(');
assert.strictEqual(c.loadTrainingZones('running'),null);
assert.strictEqual(JSON.parse(values.get('runningZones')),null);
// Saving the same number again keeps its test date. A new number gets today's date.
{ const old='2026-01-05T00:00:00.000Z',tested=k=>JSON.parse(values.get('trainingZones'))[k].testedAt;
values.set('trainingZones',JSON.stringify({biking:{ftp:250,calculatedAt:old},swimming:{cssPace:110,calculatedAt:old},running:{referenceDist:'5K',referenceTime:'22:00',testedAt:old,calculatedAt:'2026-06-01T00:00:00.000Z'}}));
const save=(ftp,time)=>c._persistThresholdsToZones({run:{mode:'known',method:'race',raceDist:'5k',raceTime:time},bike:{mode:'known',method:'ftp',ftp:String(ftp)},swim:{mode:'known',method:'pace',cssPace:'110'}});
save(250,'22:00');save(250,'22:00');for(const k of ['biking','swimming','running'])assert.strictEqual(tested(k),old,k);
save(260,'21:30');assert(tested('biking')>old&&tested('running')>old);assert.strictEqual(tested('swimming'),old); }
console.log('Race-result replacement, coherent CSS, partial/full max clearing, history, and retry queue verified');
