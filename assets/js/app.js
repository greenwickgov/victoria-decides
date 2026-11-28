(() => {
'use strict';
const $=id=>document.getElementById(id), fmt=v=>v==null?'—':Number(v).toLocaleString('en-AU'), pct=v=>v==null?'—':Number(v).toFixed(1)+'%', esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const P={LAB:{name:'Labor',css:'lab'},LIB:{name:'Liberal',css:'coal'},NAT:{name:'Nationals',css:'grn'},COAL:{name:'Coalition',css:'coal'},GRN:{name:'Greens',css:'grn'},ONP:{name:'One Nation',css:'onp'},IND:{name:'Independent',css:'oth'},OTH:{name:'Others',css:'oth'}};
const groups=[['Labor',['LAB'],'lab'],['Coalition',['COAL','LIB','NAT'],'coal'],['Greens',['GRN'],'grn'],['One Nation',['ONP'],'onp'],['Others',['OTH','IND'],'oth']];
let result=null,health=null,base=[],saved=[],view='summary',mapView='live',selected=null,busy=false,lastPageCheck=0;
try{saved=JSON.parse(localStorage.getItem('vd-seats')||'[]');if(!Array.isArray(saved))saved=[];const theme=localStorage.getItem('vd-theme');if(theme==='light')document.documentElement.dataset.theme='light';}catch{}
const colour=p=>'var(--'+(P[p]?.css||'empty')+')';
const party=p=>P[p]?.name||'Awaiting results';
const status=d=>({awaiting:'Awaiting results',counting:'Counting',called:'Called by source',declared:'Declared'}[d.status]||'Awaiting results');
const time=v=>v&&!isNaN(Date.parse(v))?new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Melbourne',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).format(new Date(v))+' AEDT':'—';
const sum=(obj,codes)=>codes.reduce((s,c)=>s+(obj?.[c]||0),0);
const exactSum=(obj,codes)=>codes.every(c=>obj?.[c]!=null)?codes.reduce((s,c)=>s+obj[c],0):null;
const byName=()=>new Map((result?.districts||[]).map(d=>[d.name,d]));
function districts(){const live=byName();return base.map(d=>({...d,...(live.get(d.name)||{}),status:live.get(d.name)?.status||'awaiting'}));}
function leadText(d){return d.leader_2026?party(d.leader_2026)+(d.status==='declared'?' declared':d.status==='called'?' called':' leading'):'Awaiting results';}
function closeMargin(d){const cp=d.two_cp;if(cp?.length===2&&cp.every(c=>c.pct!=null))return Math.abs(cp[0].pct-cp[1].pct);return Infinity;}
function saveButton(name){return '<button class="save" data-save="'+esc(name)+'" aria-label="'+(saved.includes(name)?'Remove ':'Save ')+esc(name)+'" aria-pressed="'+saved.includes(name)+'">'+(saved.includes(name)?'★':'☆')+'</button>';}
function card(d){return '<article class="seat-card" style="--c:'+colour(d.leader_2026)+'"><div class="card-top"><p class="eyebrow">'+esc(d.region||'VICTORIAN ELECTORATE')+'</p>'+saveButton(d.name)+'</div><h3><button class="seat-open" data-seat="'+esc(d.name)+'">'+esc(d.name)+'</button></h3><span class="seat-status">'+esc(leadText(d))+'</span><div class="card-bottom"><span>'+pct(d.percent_counted)+' counted</span><span>2022: '+esc(party(d.holder_2022))+'</span></div></article>';}
function renderSummary(){
 const r=result,total=r.seats_total||88,called=r.seats_called||0;
 $('votes-counted').textContent=fmt(r.votes_counted);$('counted').textContent=pct(r.percent_counted);$('called').textContent=called;$('doubt').textContent=total-called;$('chamber-doubt').textContent=total-called;
 $('source-time').textContent=time(r.last_updated);$('source-description').textContent=r.last_updated_source||'Public structured results; no polling projections.';
 for(const id of ['credit','source-link']){$(id).textContent=id==='credit'?r.source:'View result source';$(id).href=safeURL(r.source_url);}
 $('race-bars').innerHTML=groups.map(([name,codes,c])=>'<div class="race-row" style="--c:var(--'+c+')"><span class="race-name"><i class="dot"></i>'+name+'</span><strong class="race-number">'+sum(r.seats,codes)+'</strong><div class="track" role="img" aria-label="'+name+': '+sum(r.seats,codes)+' seats called"><i class="fill" style="width:'+sum(r.seats,codes)/total*100+'%"></i></div></div>').join('');
 const winner=groups.find(g=>sum(r.seats,g[1])>=45);
 $('race-note').textContent=winner?winner[0]+' has reached 45 seats in the source’s seat calls. Official declarations remain with the VEC.':'45 seats form a majority. Solid totals are source calls; leads in incomplete counts are listed separately.';
 let cells=[];for(const [name,codes,c] of groups)for(let i=0;i<sum(r.seats,codes);i++)cells.push('<i style="--c:var(--'+c+')" title="'+name+' · called"></i>');
 while(cells.length<88)cells.push('<i title="In doubt"></i>');$('chamber').innerHTML=cells.join('');
 freshness();
}
function renderParties(){
 const imported=result.party_totals?.[view==='summary'?'summary':'all'];
 if(imported){$('party-rows').innerHTML=imported.map(p=>{const leading=districts().filter(d=>d.status==='counting'&&(p.code==='COAL'?['LIB','NAT','COAL'].includes(d.leader_2026):p.code==='OTH'?!['LAB','LIB','NAT','COAL','GRN','ONP'].includes(d.leader_2026)&&d.leader_2026:p.code===d.leader_2026)).length;return '<tr style="--c:'+colour(p.code)+'"><td><span class="party-name"><i class="dot"></i>'+esc(p.name)+'</span></td><td>'+fmt(p.votes)+'</td><td><div class="party-vote"><span class="mini-track"><i style="width:'+(p.share||0)+'%"></i></span>'+pct(p.share)+'</div></td><td class="seat-total">'+fmt(p.seats)+'</td><td>'+leading+'</td></tr>';}).join('');return;}
 const rows=view==='summary'?groups:Object.entries(P).filter(([c])=>c!=='COAL').map(([c,p])=>[p.name,[c],p.css]);
 if(view==='all'&&result.seats?.COAL!=null)rows.splice(1,0,['Coalition (combined)',['COAL'],'coal']);
 const ds=districts();
 $('party-rows').innerHTML=rows.map(([name,codes,c])=>{
 const votes=exactSum(result.primary_vote_totals,codes),share=exactSum(result.primary_vote_pct,codes),leading=ds.filter(d=>d.status==='counting'&&codes.includes(d.leader_2026)).length;
 const separateUnavailable=view==='all'&&codes.some(c=>['LIB','NAT'].includes(c))&&result.seats?.COAL!=null&&result.seats?.[codes[0]]==null;
 return '<tr style="--c:var(--'+c+')"><td><span class="party-name"><i class="dot"></i>'+name+'</span></td><td>'+fmt(votes)+'</td><td><div class="party-vote"><span class="mini-track"><i style="width:'+(share||0)+'%"></i></span>'+pct(share)+'</div></td><td class="seat-total">'+(separateUnavailable?'—':sum(result.seats,codes))+'</td><td>'+leading+'</td></tr>';
 }).join('');
}
function renderSeats(){
 const ds=districts();$('saved-count').textContent=saved.length;
 const watches=ds.filter(d=>saved.includes(d.name));
 $('watch-cards').innerHTML=watches.length?watches.map(card).join(''):'<div class="empty"><strong>Keep the seats that matter close.</strong>Tap the star beside any electorate to follow it here. Your selection stays on this device.</div>';
 $('key-cards').innerHTML=[...ds].sort((a,b)=>closeMargin(a)-closeMargin(b)||(a.margin_2022??99)-(b.margin_2022??99)).slice(0,6).map(card).join('');
 $('seat-grid').innerHTML=ds.map(d=>{const code=mapView==='previous'?d.holder_2022:d.leader_2026,cl=code?(mapView==='previous'||['called','declared'].includes(d.status)?'coloured':'leading'):'';return '<button class="seat-tile '+cl+'" style="--c:'+colour(code)+'" data-seat="'+esc(d.name)+'" aria-label="'+esc(d.name+' · '+(mapView==='previous'?'2022 holder: '+party(code):leadText(d)))+'" title="'+esc(d.name+' · '+(mapView==='previous'?'2022 holder: '+party(code):leadText(d)))+'">'+esc(d.name)+'</button>';}).join('');
 $('explorer-description').textContent=mapView==='previous'?'Historical view: party that won each seat in 2022. Select a seat for details.':'Select a seat to see its result. Filled tiles are called; striped tiles are leading.';
 renderTable();
}
function renderTable(){
 const q=$('search').value.trim().toLowerCase(),st=$('status-filter').value,pt=$('party-filter').value,sort=$('sort').value;
 const rows=districts().filter(d=>d.name.toLowerCase().includes(q)&&(!st||(st==='saved'?saved.includes(d.name):st===d.status))&&(!pt||(pt==='COAL'?['LIB','NAT','COAL'].includes(d.leader_2026):pt===d.leader_2026)));
 rows.sort((a,b)=>sort==='count'?(b.percent_counted||0)-(a.percent_counted||0)||a.name.localeCompare(b.name):sort==='close'?closeMargin(a)-closeMargin(b)||a.name.localeCompare(b.name):sort==='margin'?(a.margin_2022??99)-(b.margin_2022??99):a.name.localeCompare(b.name));
 $('result-count').textContent=rows.length+' of 88 electorates';$('no-results').hidden=rows.length>0;
 $('district-rows').innerHTML=rows.map(d=>'<tr><td><button class="seat-open" data-seat="'+esc(d.name)+'">'+esc(d.name)+'</button><small>'+esc(d.region)+'</small></td><td><span class="tag" style="--c:'+(d.leader_2026?colour(d.leader_2026):'var(--muted)')+'">'+esc(leadText(d))+'</span></td><td>'+pct(d.percent_counted)+'</td><td><span class="muted">'+esc(party(d.holder_2022))+'</span></td><td>'+saveButton(d.name)+'</td></tr>').join('');
}
function safeURL(url){try{const u=new URL(url);return u.protocol==='https:'?u.href:'#about';}catch{return '#about';}}
function detail(name,open=true){
 const d=districts().find(x=>x.name===name);if(!d)return;selected=name;
 const cs=d.candidates||[],cp=d.two_cp||[];
 const voteRows=(candidates)=>candidates.map(c=>'<div class="candidate" style="--c:'+colour(c.party)+'"><div class="candidate-title"><span>'+esc(c.name||party(c.party))+' <small class="muted">'+esc(party(c.party))+'</small></span><strong>'+pct(c.pct)+'</strong></div><div class="track"><i class="fill" style="width:'+Math.max(0,Math.min(100,Number(c.pct)||0))+'%"></i></div>'+(c.votes!=null?'<small class="muted">'+fmt(c.votes)+' votes</small>':'')+'</div>').join('');
 $('seat-detail').innerHTML='<div class="dialog-title"><h2 id="seat-title">'+esc(d.name)+'</h2>'+saveButton(d.name)+'</div><span class="tag" style="--c:'+(d.leader_2026?colour(d.leader_2026):'var(--muted)')+'">'+esc(leadText(d))+'</span><p class="body-copy">'+esc(d.region)+' · '+status(d)+'</p><div class="dialog-metrics"><div><span>Counted</span><strong>'+pct(d.percent_counted)+'</strong></div><div><span>Votes counted</span><strong>'+fmt(d.votes_counted)+'</strong></div><div><span>2022 margin</span><strong>'+pct(d.margin_2022)+'</strong></div></div><h3>Two-candidate preferred</h3>'+(cp.length?voteRows(cp):'<p class="body-copy">No verified 2CP figures are available in this snapshot.</p>')+'<h3>First preferences</h3>'+(cs.length?voteRows(cs):'<p class="body-copy">Candidate vote totals are not supplied in this snapshot. Check the result source for its latest detailed count.</p>')+'<p class="caption">2022: '+esc(party(d.holder_2022))+' · '+esc(d.member_2022||'')+'. Historical margin shown above.</p><p class="caption">Electorate source updated: '+time(d.updated||result.last_updated)+'</p><a class="dialog-link" href="'+esc(safeURL(d.source_url||result.source_url))+'" target="_blank" rel="noopener">View latest source results</a>';
 if(open&&!$('seat-dialog').open){$('seat-dialog').showModal();history.replaceState(null,'','#seat='+encodeURIComponent(name));}
}
function freshness(){if(!result)return;
 const age=Date.now()-Date.parse(result.last_updated),stale=!Number.isFinite(age)||age>20*60*1000,live=result.status==='live';
 $('source-age').textContent=Number.isFinite(age)?(age<60000?'Updated less than a minute ago':Math.floor(age/60000)+' minutes since source update'):'Source time unavailable';
 $('live-label').textContent=stale?'SOURCE UPDATE DELAYED':live?'RESULTS UPDATING':'AWAITING PUBLISHED RESULTS';$('signal').classList.toggle('live',live&&!stale&&health?.ok!==false);
 const unavailable=health?.ok===false;
 $('notice').classList.toggle('warning',stale||unavailable);
 $('notice').textContent=unavailable?'The importer could not verify the latest source. Showing the last verified snapshot from '+time(result.last_updated)+'.':stale?'The source snapshot is more than 20 minutes old. Displayed figures are from '+time(result.last_updated)+'. Check the source for newer results.':live?'Counting is under way. Seat calls are the source’s assessments and remain provisional until officially declared.':'The result source has not published counted votes in this snapshot. No polling estimates are included.';
 $('checked').textContent='Last source check: '+time(health?.last_checked);
}
async function load(){if(busy)return;busy=true;$('refresh').disabled=true;
 try{
 const paths=['data/results.json','data/health.json',...(base.length?[]:['data/districts.json'])];
 const rs=await Promise.allSettled(paths.map(async p=>{const r=await fetch(p+'?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(r.status);return r.json();}));
 if(rs[0].status!=='fulfilled')throw Error('Snapshot unavailable');
 const r=rs[0].value;if(!r.seats||!Array.isArray(r.districts)||!Number.isFinite(Date.parse(r.last_updated)))throw Error('Invalid snapshot');
 if(rs[2]?.status==='fulfilled')base=rs[2].value.districts;
 if(!base.length)throw Error('Electorate index unavailable');
 result=r;health=rs[1].status==='fulfilled'?rs[1].value:{ok:false};lastPageCheck=Date.now();
 $('connection').textContent='Page connected · checked '+new Date().toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'});
 renderSummary();renderParties();renderSeats();
 if($('seat-dialog').open&&selected)detail(selected,false);
 const deep=location.hash.startsWith('#seat=')?decodeURIComponent(location.hash.slice(6)):null;if(deep&&!$('seat-dialog').open)detail(deep);
 }catch(e){$('connection').textContent='Connection unavailable · last successful page check '+(lastPageCheck?new Date(lastPageCheck).toLocaleTimeString('en-AU'):'not yet received');$('notice').classList.add('warning');$('notice').textContent='Unable to load new results. '+(result?'The last successfully loaded snapshot remains on screen.':'Please refresh or open the official result source.');}
 finally{busy=false;$('refresh').disabled=false;}
}
$('refresh').addEventListener('click',load);
$('theme').addEventListener('click',()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;try{localStorage.setItem('vd-theme',theme);}catch{}});
$('share').addEventListener('click',async()=>{try{if(navigator.share)await navigator.share({title:'Victoria Decides 2026',url:location.href});else{await navigator.clipboard.writeText(location.href);$('share').textContent='Link copied';setTimeout(()=>$('share').textContent='Share results',2000);}}catch{$('share').textContent='Share cancelled';setTimeout(()=>$('share').textContent='Share results',2000);}});
document.addEventListener('click',e=>{
 const s=e.target.closest('[data-save]');if(s){const name=s.dataset.save;saved=saved.includes(name)?saved.filter(n=>n!==name):[...saved,name];try{localStorage.setItem('vd-seats',JSON.stringify(saved));}catch{}renderSeats();if(selected&&$('seat-dialog').open)detail(selected,false);return;}
 const seat=e.target.closest('[data-seat]');if(seat){detail(seat.dataset.seat);return;}
 const p=e.target.closest('[data-party-view]');if(p){view=p.dataset.partyView;document.querySelectorAll('[data-party-view]').forEach(b=>{b.classList.toggle('selected',b===p);b.setAttribute('aria-pressed',String(b===p));});renderParties();}
 const m=e.target.closest('[data-map-view]');if(m){mapView=m.dataset.mapView;document.querySelectorAll('[data-map-view]').forEach(b=>{b.classList.toggle('selected',b===m);b.setAttribute('aria-pressed',String(b===m));});renderSeats();}
});
for(const id of ['search','status-filter','party-filter','sort'])$(id).addEventListener('input',()=>{if(result)renderTable();});
$('clear').addEventListener('click',()=>{for(const id of ['search','status-filter','party-filter'])$(id).value='';$('sort').value='name';renderTable();});
$('close-dialog').addEventListener('click',()=>$('seat-dialog').close());
$('seat-dialog').addEventListener('click',e=>{if(e.target===$('seat-dialog')){const b=$('seat-dialog').getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)$('seat-dialog').close();}});
$('seat-dialog').addEventListener('close',()=>{selected=null;if(location.hash.startsWith('#seat='))history.replaceState(null,'','#electorates');});
function nav(){const hash=location.hash||'#results';document.querySelectorAll('[data-nav]').forEach(a=>{a.classList.toggle('active',a.hash===hash);if(a.hash===hash)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});}
window.addEventListener('hashchange',()=>{nav();if(location.hash.startsWith('#seat='))detail(decodeURIComponent(location.hash.slice(6)));});nav();
$('regions').innerHTML=['Eastern Victoria','North-Eastern Metropolitan','Northern Metropolitan','Northern Victoria','South-Eastern Metropolitan','Southern Metropolitan','Western Metropolitan','Western Victoria'].map(n=>'<div class="region">'+n+'<small>5 seats · Awaiting results</small></div>').join('');
load();setInterval(()=>{if(!document.hidden)load();},30000);setInterval(freshness,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
})();
