import {calculate, readNumber} from './rechner.js';

const $ = id => document.getElementById(id);
const set = (id, value) => { $(id).textContent = value; };
const money = new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR',maximumFractionDigits:0});
const eur = n => money.format(Math.abs(n)<0.000001 ? 0 : n);
const number = (n,pct=false) => n.toLocaleString('de-DE',{minimumFractionDigits:pct?1:0,maximumFractionDigits:2});
const create = (tag, text) => {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  return item;
};
const fields = [];
let detailed = false;
let currentTab = 0;
const tabs = Array.from(document.querySelectorAll('[role=tab]'));

function input(group,key,title,initial,unit='€',min=0) {
  const pct = unit === '%';
  const label = create('label');
  label.append(create('span',title));
  const box = create('div');
  box.className='field';
  const f = create('input');
  f.type='text';
  f.inputMode='decimal';
  f.id=key;
  f.spellcheck=false;
  f.defaultValue=number(initial,pct);
  f.setAttribute('aria-label', title + (pct?' in Prozent':' in Euro'));
  f.addEventListener('focus',()=>f.select());
  f.addEventListener('blur',()=>{
    const n=readNumber(f.value,pct);
    if(Number.isFinite(n)) f.value=number(n,pct);
  });
  box.append(f,create('span',unit));
  label.append(box);
  $(group).append(label);
  fields.push({f,key,title,initial,pct,min,group,tab:group==='project'?1:group==='risks'?2:0});
}
input('quick','rent','Heutige Kaltmiete',1100);
input('quick','savings','Bisherige Sparrate',1500,'€',-1e9);
input('quick','extra','Mehrkosten im Haus',350,'€',-1e9);
input('detail','net1','Nettoeinkommen 1',3000);
input('detail','net2','Weiteres Nettoeinkommen',2000);
input('detail','expenses','Ausgaben ohne Wohnen',2100);
input('detail','running','Hauskosten ohne Rate',650);
input('quick','buffer','Wunschpuffer',400);
input('project','build','Bau inkl. Nebenkosten',450000);
input('project','cash','Eigenmittel ohne Grundstück',50000);
input('project','land','Grundstück noch zu zahlen',0);
const duration=create('label');
duration.append(create('span','Zinsbindung'));
const years=create('select');
years.id='years';
for(const n of [5,10,15,20,25,30]) years.add(new Option(n+' Jahre',n,n===10,n===10));
duration.append(years);
$('project').append(duration);
input('project','apr','Sollzins pro Jahr',4,'%');
input('project','repay','Anfängliche Tilgung',2,'%',0.01);
input('risks','loss','Weniger Netto pro Monat',1000);
input('risks','overrun','Höhere Baukosten',15,'%');
input('risks','nextApr','Anschlusszins pro Jahr',6,'%');

function tab(index, focus=false) {
  currentTab=index;
  tabs.forEach((element,i)=>{
    const selected = index===i;
    element.setAttribute('aria-selected',String(selected));
    element.tabIndex=selected?0:-1;
    $('p'+i).hidden=!selected;
  });
  if(focus) tabs[index].focus({preventScroll:true});
}
tabs.forEach((element,index)=>{
  element.addEventListener('click',()=>tab(index));
  element.addEventListener('keydown',e=>{
    const i={ArrowLeft:(index+2)%3,ArrowRight:(index+1)%3,Home:0,End:2}[e.key];
    if(i!==undefined){ e.preventDefault();tab(i,true); }
  });
});
for(const button of document.querySelectorAll('[data-next]')){
  button.addEventListener('click',()=>{
    const invalid=$('p'+currentTab).querySelector('[aria-invalid=true]');
    if(invalid){ invalid.focus();return; }
    tab(Number(button.dataset.next),true);
    if(tabs[0].getBoundingClientRect().top<0) document.querySelector('.inputs').scrollIntoView({block:'start'});
  });
}
for (const link of document.querySelectorAll('.jump')) {
  link.addEventListener('click',()=>{
    const result=$('results').hidden?$('error'):$('results');
    result.scrollIntoView({block:'start'});
    result.focus({preventScroll:true});
  });
}
const quickText=$('guidance').textContent;
function setMode(state) {
  detailed=state;
  const buffer=$('buffer').closest('label');
  $(detailed?'detail':'quick').append(buffer);
  $('quick').hidden=detailed;
  $('detail').hidden=!detailed;
  $('switch').querySelector('span').textContent=detailed?'Mit Sparrate rechnen':'Mit Einkommen rechnen';
  set('guidance',detailed?'Nutze das sichere Haushaltsnetto. Erfasse Kredite und jährliche Ausgaben anteilig. Bei den Hauskosten zählen Betriebskosten, Versicherungen, Steuern und Rücklagen.':quickText);
  update();
}
$('switch').addEventListener('click',()=>setMode(!detailed));
$('finances').addEventListener('submit',e=>e.preventDefault());
$('finances').addEventListener('input',update);
years.addEventListener('change',update);
$('restart').addEventListener('click',()=>{
  $('restartDialog').returnValue='';
  $('restartDialog').showModal();
});
$('restartDialog').addEventListener('close',()=>{
  if($('restartDialog').returnValue!=='reset')return;
  $('finances').reset();
  tab(0);
  setMode(false);
  $('schedule').open=false;
  $('help').open=false;
});
$('paper').addEventListener('click',()=>window.print());

function update(){
  const v={detailed,years:Number(years.value)};
  let changed=v.years!==10;
  let invalid=null;
  for(const item of fields){
    const {group,f,pct,min,key,initial}=item;
    if ($(group).hidden && key!=='buffer') {
      f.removeAttribute('aria-invalid');
      continue;
    }
    const n=readNumber(f.value,pct);
    const valid=Number.isFinite(n) && n>=min && n<=(pct?100:1e9);
    f.setAttribute('aria-invalid',String(!valid));
    if(!valid&&!invalid)invalid=item;
    if(n!==initial)changed=true;
    v[key]=n;
  }
  $('mode').classList.toggle('changed',changed);
  set('mode',changed?'Angepasst':'Beispielwerte');
  for(const id of ['results','more','stressResult','printValues']) $(id).hidden=!!invalid;
  $('waiting').hidden=$('error').hidden=!invalid;
  $('paper').disabled=!!invalid;
  if(invalid){
    const range=invalid.pct?(invalid.min?'0,01 bis 100 %':'0 bis 100 %'):(invalid.min<0?'Betrag bis ±1 Mrd. €':'0 bis 1 Mrd. €');
    set('error','Bitte prüfe „'+invalid.title+'“ im Bereich '+tabs[invalid.tab].textContent.trim()+' ('+range+').');
    return;
  }
  const c=calculate(v);
  render(v,c);
  printValues(v);
}
function render(v,c) {
  const {base,available,total,credit,free,gap,budgets}=c;
  const target=budgets[1].limit;
  set('budget',target===null?'Kein Spielraum':eur(target));
  const off=Math.round(total)-target;
  const comparison=off===0?'im Budget':eur(Math.abs(off))+(off>0?' darüber':' darunter');
  set('planned',target===null?'Der Puffer ist schon ohne Kredit zu hoch.':'Geplant '+eur(total)+' · '+comparison);
  set('loan',eur(credit));
  set('payment',eur(base.monthly));
  set('balanceLabel','Rest nach '+v.years+' J.');
  set('balance',eur(base.debt));
  set('left',eur(free));
  const status=free<-.005?'bad':gap<-.005?'tight':'good';
  $('left').className=status;
  const max=Math.max(0,base.monthly,available);
  const fraction=max>0?Math.min(1,base.monthly/max):0;
  $('paid').style.width=fraction*100+'%';
  $('remaining').style.width=max>0?(1-fraction)*100+'%':'0%';
  set('rateCaption','Kreditrate '+eur(base.monthly));
  set('restCaption',free<-.005?'Fehlbetrag '+eur(-free):'Frei '+eur(free));
  $('restCaption').parentElement.classList.toggle('negative',free<-.005);
  $('verdict').className=status;
  let verdict;
  if(status==='bad'){
    verdict='Dir fehlen monatlich '+eur(-free)+' für laufende Kosten und Rate, noch vor dem Puffer.';
  }else if(status==='tight'){
    verdict='Zum Wunschpuffer von '+eur(v.buffer)+' fehlen dir monatlich '+eur(-gap)+'.';
  }else if(Math.abs(gap)<.005){
    verdict='Dein Wunschpuffer von '+eur(v.buffer)+' bleibt genau erhalten.';
  }else{
    verdict='Über deinen Wunschpuffer von '+eur(v.buffer)+' hinaus bleiben dir '+eur(gap)+' im Monat.';
  }
  set('verdict',verdict);
  set('capacity',target===null?'Bei deinem Wunschpuffer ist keine Rate möglich.':'Mögliche Rate mit Wunschpuffer '+eur(Math.max(0,budgets[1].rate))+' / Monat');
  $('choices').replaceChildren();
  budgets.forEach((b,i)=>{
    const cell=create('div');
    cell.className='choice';
    const name=create('h3',['Komfortabel','Dein Plan','Ohne Puffer'][i]);
    cell.append(name,create('strong',b.limit===null?'Nicht gedeckt':eur(b.limit)));
    cell.append(create('span',eur(b.reserve)+' frei'+(b.limit===null?'':' · max. '+eur(b.rate)+' Rate')));
    $('choices').append(cell);
  });
  const scenarioNames=['Weniger Netto','Teurerer Bau','Anschlusszins','Alles zusammen'];
  $('stressRows').replaceChildren();
  c.scenarios.forEach((s,i)=>{
    const row=create('div');
    const left=create('b',eur(s.free));
    left.className=s.free<-.005?'bad':s.free<v.buffer-.005?'tight':'good';
    row.append(create('span',scenarioNames[i]),create('span',eur(s.rate)),left);
    $('stressRows').append(row);
  });
  set('stressHint','Jeweils vor Abzug des Puffers. Die letzten beiden Zeilen gelten nach '+v.years+' Jahren bei unverändertem Tilgungsende. Das Baubudget zeigt immer den Ausgangsfall.');
  set('length','bis Jahr '+v.years);
  const {rows,term}=base;
  const plan=credit===0?'Für das geplante Projekt ist kein neuer Kredit nötig.':
    'Bei gleichbleibendem Sollzins und gleicher Rate wäre der Kredit nach '+Math.floor(term/12)+' J. und '+(term%12)+' Mon. getilgt. Die Zinsen bis zum Ende der Zinsbindung betragen '+eur(rows.reduce((sum,r)=>sum+r.interest,0))+'.';
  set('projection',plan);
  $('yearRows').closest('table').hidden=!rows.length;
  $('yearRows').replaceChildren();
  for(const row of rows){
    const tr=create('tr');
    tr.append(create('td',row.year),create('td',eur(row.interest)),create('td',eur(row.repaid)),create('td',eur(row.debt)));
    $('yearRows').append(tr);
  }
  $('timeline').replaceChildren();
  if(credit>0){
    const values=[credit,...rows.map(row=>row.debt)];
    const graph=create('div');
    graph.className='graph';
    graph.setAttribute('aria-hidden','true');
    values.forEach((amount,i)=>{
      const bar=create('i');
      bar.style.height=(amount/credit*100)+'%';
      bar.title='Jahr '+i+' · '+eur(amount);
      graph.append(bar);
    });
    const text=create('div');
    text.className='graph-caption';
    text.append(create('span','Start · '+eur(credit)),create('span','Jahr '+rows.length+' · '+eur(base.debt)));
    $('timeline').append(graph,text);
  }
}
function printValues(v){
  const area=$('printValues');
  area.replaceChildren(create('h2','Rechengrundlage · '+$('mode').textContent));
  const dl=create('dl');
  for(const {title,pct,key} of fields){
    if(!(key in v)) continue;
    dl.append(create('dt',title),create('dd',pct?number(v[key],true)+' %':eur(v[key])));
  }
  dl.append(create('dt','Zinsbindung'),create('dd',v.years+' Jahre'));
  area.append(dl,create('h2','Stresstest'),$('stressResult').cloneNode(true));
  for (const child of area.querySelectorAll('[id]'))child.removeAttribute('id');
  area.lastElementChild.children[1].className='stress-print';

}
update();
