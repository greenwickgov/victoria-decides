/** Imports public structured result facts; never imports articles or polling predictions.
 * No key required. Source election calls are media calls, not VEC declarations.
 * Keeps the last good snapshot on failure, with separate retrieval health metadata.
 */
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const url='https://www.abc.net.au/news/elections/vic/2026/results';
export const codes={ALP:'LAB',LAB:'LAB',LIB:'LIB',NAT:'NAT',GRN:'GRN',ONP:'ONP',IND:'IND',OTH:'OTH','L/NP':'COAL'};
const code=p=>codes[typeof p==='string'?p:p?.code]||'OTH';
const number=v=>v!==null && v!==undefined && v!=='' && Number.isFinite(Number(v))?Number(v):null;
const sum=a=>a.reduce((s,x)=>s+x,0);
function collect(html){
 const m=html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
 if(!m)throw Error('Public source schema changed: structured results missing');
 const payload=JSON.parse(m[1]), found=[];
 function walk(v){if(!v||typeof v!=='object')return;if(v.meta?.electionCode && v.meta.electionCode!=='VIC26')throw Error('Wrong election');if(v.results&&typeof v.results==='object')found.push(v.results);for(const x of Object.values(v))walk(x);}
 walk(payload);
 return found;
}
export function extract(html){
 const found=collect(html);
 const electorates=found.find(x=>Array.isArray(x.electorates))?.electorates;
 const overall=found.find(x=>x.totalSeats===88&&Array.isArray(x.results));
 if(!electorates||electorates.length!==88||new Set(electorates.map(d=>d.name)).size!==88||!overall)throw Error('Incomplete election snapshot');
 if(!Number.isFinite(Date.parse(overall.updated)))throw Error('Source timestamp missing');
 const seats={LAB:0,COAL:0,GRN:0,ONP:0,OTH:0};
 for(const p of overall.results){const n=number(p.seats);if(n===null||n<0||!Number.isInteger(n))throw Error('Invalid seat total');seats[code(p.code)]=(seats[code(p.code)]||0)+n;}
 if(sum(Object.values(seats))>88)throw Error('Seat total exceeds 88');
 const districts=electorates.map(d=>{
  const counted=number(d.counted), votes=number(d.totalVotes), active=(counted>0||votes>0);
  if(counted!==null&&(counted<0||counted>100))throw Error('Invalid count percentage');
  // The source's predicted object and predicted2CP are deliberately excluded.
  const leading=d.leadingCandidate, trailing=d.trailingCandidate;
  const cand=c=>c&&typeof c==='object'?{name:c.name||c.candidateName||null,party:code(c.party),votes:number(c.votes),pct:number(c.pct)}:null;
  const leader=cand(leading);
  const dial=(d.swingDial||[]).filter(c=>c.name&&c.name!=='-').map(c=>({name:c.name,party:code(c.party),votes:null,pct:number(c.simple2CP)}));
  const two_cp=dial.length===2&&dial.every(c=>c.pct!==null)?dial:[];
  return {name:d.name,code:d.code,status:!active?'awaiting':d.isFinalResult?'declared':d.isDoubtful===false?'called':'counting',leader_2026:active&&leader?leader.party:null,leader_name:active?leader?.name:null,percent_counted:counted,votes_counted:votes,updated:d.updated,holding_party:code(d.holdingParty),source_margin:number(d.margin),candidates:[],two_cp,source_url:url};
 });
 const votes=sum(districts.map(d=>d.votes_counted||0));
 const counted=number(overall.counted);
 if(counted===null||counted<0||counted>100)throw Error('Invalid statewide percentage');
 const called=sum(Object.values(seats));
 if(number(overall.inDoubt)!==88-called)throw Error('Inconsistent source seat totals');
 return {status:votes>0||counted>0||called>0?'live':'awaiting-results',status_label:votes>0?'RESULTS UPDATING':'AWAITING PUBLISHED RESULTS',seats,seats_called:called,seats_counted:districts.filter(d=>d.status!=='awaiting').length,seats_total:88,seats_for_majority:45,votes_counted:votes,percent_counted:counted,districts,last_updated:overall.updated,source:'ABC News election results',source_url:url,last_updated_source:'Public structured results. Seat calls are the source’s assessment; only seats marked declared are final.',primary_vote_pct:{},primary_vote_totals:{},primary_vote_swing_vs_2022:{},tpp_pct:{LAB:null,COAL:null}};
}
export function extractParties(html,snapshot){
 const r=collect(html).find(r=>r.totals?.parties?.ALL?.data);
 if(!r||r.updated!==snapshot.last_updated)throw Error('Party totals timestamp does not match the overview');
 const parse=rows=>rows.map(p=>{
  const votes=number(p.voteCount), share=number(p.vote),seats=number(p.seatsWon);
  if(votes===null||votes<0||!Number.isInteger(votes)||share===null||share<0||share>100||seats===null||seats<0||!Number.isInteger(seats))throw Error('Invalid party figures');
  return {name:p.name,code:codes[p.code]||p.code,votes,share: snapshot.status==='live'?share:null,seats};
 });
 const all=parse(r.totals.parties.ALL.data), summary=parse(r.totals.accumulatedParties.ALL.data);
 if(sum(summary.map(p=>p.seats))!==snapshot.seats_called||sum(all.map(p=>p.seats))!==snapshot.seats_called)throw Error('Party seat totals disagree');
 for(const p of summary)if(p.seats!==(snapshot.seats[p.code]||0))throw Error('Party total differs from overview');
 return {party_totals:{all,summary},party_updated:r.updated};
}
export function validateSnapshot(next,base){
 if(Date.parse(next.last_updated)<Date.parse(base.last_updated)&&base.status==='live')throw Error('Source is older than the saved results');
 if(base.status==='live'&&next.status!=='live')throw Error('Refusing pre-count reset');
 const known=new Set(JSON.parse(readFileSync(resolve(root,'data/districts.json'))).districts.map(d=>d.name));
 if(next.districts.some(d=>!known.has(d.name)))throw Error('Unknown electorate');
 return next;
}
async function main(){
 const file=resolve(root,'data/results.json'), base=JSON.parse(readFileSync(file));
 const checked=new Date().toISOString();
 let health;
 try{
  const local=process.env.RESULTS_HTML_FILE;
  const html=local?readFileSync(local,'utf8'):await (async()=>{const r=await fetch(url+'?v='+Date.now(),{signal:AbortSignal.timeout(25000),headers:{Accept:'text/html','User-Agent':'VictoriaDecides/2.0 (+https://greenwickgov.github.io/victoria-decides/)'}});if(!r.ok)throw Error('Source HTTP '+r.status);return r.text();})();
  const parsed=validateSnapshot(extract(html),base);
  let partyData={};
  try{
   let partyHtml;
   if(process.env.RESULTS_PARTY_HTML_FILE)partyHtml=readFileSync(process.env.RESULTS_PARTY_HTML_FILE,'utf8');
   else if(!local){const res=await fetch('https://www.abc.net.au/news/elections/vic-election-2026/results/party-totals?v='+Date.now(),{signal:AbortSignal.timeout(25000)});if(!res.ok)throw Error('Party source unavailable');partyHtml=await res.text();}
   if(partyHtml)partyData=extractParties(partyHtml,parsed);
  }catch{console.log('Party breakdown unavailable or out of sync; not publishing mismatched totals.');}
  const next={election:'2026 Victorian state election',election_date:'2026-11-28',...parsed,...partyData};
  const text=JSON.stringify(next,null,2)+'\n';
  if(readFileSync(file,'utf8')!==text)writeFileSync(file,text);
  health={last_checked:checked,ok:true,source_url:url,source_updated:next.last_updated};
  console.log('Imported 88 electorates; source time '+next.last_updated+'; '+next.seats_called+' seats called.');
 }catch(e){health={last_checked:checked,ok:false,message:'Results source unavailable or failed validation. Last verified figures retained.'}; console.error(health.message,e.message);}
 writeFileSync(resolve(root,'data/health.json'),JSON.stringify(health,null,2)+'\n');
}
if(process.argv[1]===fileURLToPath(import.meta.url))await main();
