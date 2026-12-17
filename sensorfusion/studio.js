/* Darstellung bleibt von der Rechenkette getrennt. Nur die Wiedergabe darf
   beim Erkunden spulen. Im Live-Betrieb läuft der Sensorstrom weiter. */
function createStudio({ $, A, state, log, seekTo, prep, fmt, hms, distT, redraw }) {
  const { metrics, nearest } = Telemetry;
  const clamp01 = n => Math.max(0, Math.min(1, n));
  const palette = ['#4c68fe','#29c9ff','#40efc2','#ffcc5e','#ff6577'];
  const thermal = ['#0b1220','#37348b','#207ece','#32e6cf','#ffe680','#ffffff'];
  function ramp(colors) {
    const rgb = colors.map(c => c.slice(1).match(/../g).map(s => parseInt(s, 16)));
    return Array.from({length:256}, (_, j) => {
      const t = j / 255 * (rgb.length - 1), i = Math.min(rgb.length - 2, Math.floor(t));
      return '#' + rgb[i].map((c,k) => Math.round(c + (rgb[i+1][k]-c)*(t-i)).toString(16).padStart(2,'0')).join('');
    });
  }
  const colors = ramp(palette), heat = ramp(thermal);
  const color = r => colors[Math.round(255*clamp01(r))];
  const text = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
  const time = t => hms(Math.floor(t)) + ',' + Math.floor((t % 1)*10);
  const number = (v, k) => Number.isFinite(v) ? fmt(v, metrics[k].digits) : '–';
  const unit = (v, k) => Number.isFinite(v) ? number(v,k)+' '+metrics[k].unit : '–';
  const defaultAngle = -.21;
  let view = 'trail', key = 'g', spatial = true, angle = defaultAngle, selected = null;
  let dots = [], drag = null, dirty = true, lastDraw = 0, signature = '', waterPick = null;
  const toggle = (id, prop, value) => {
    for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset[prop] === value));
  };

  function show(name) {
    view = name;
    document.querySelector('main').dataset.view = name;
    for (const el of document.querySelectorAll('.view')) el.hidden = el.id !== name;
    toggle('tabs','view',name);
    $('go').hidden = A.mode !== 'idle' || view === 'library';
    $('end').hidden = !['live','demo'].includes(A.mode) || A.rec;
    document.querySelector('nav').hidden = A.mode === 'idle';
    dirty = true;
    redraw();
  }
  function reset() {
    selected = null; waterPick = null; drag = null; dots = [];
    angle = defaultAngle; key = 'g'; dirty = true; signature = '';
    show(view);
  }
  function choose(p) {
    if (!p) return;
    if (A.play) seekTo(p.t);
    selected = p;
    dirty = true;
  }
  function setMetric(k) {
    key = k; dirty = true;
  }
  $('tabs').onclick = e => {
    const b = e.target.closest('button');
    if (b) { show(b.dataset.view); scrollTo(0,0); }
  };
  $('channel').onclick = e => {
    const b = e.target.closest('button');
    if (b) setMetric(b.dataset.key);
  };
  $('projection').onclick = e => {
    const b = e.target.closest('button');
    if (b) { spatial = b.dataset.map === '3'; dirty = true; }
  };
  $('align').onclick = () => { angle = defaultAngle; dirty = true; };
  $('follow').onclick = () => { selected = null; dirty = true; };
  $('cursor').oninput = e => choose(nearest(log().points, Number(e.target.value)));
  $('ribbon').onpointerdown = e => {
    if (!e.isPrimary) return;
    drag = { start:e.clientX, y:e.clientY, angle };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  $('ribbon').onpointermove = e => {
    if (!drag || !e.isPrimary || !spatial || $('align').disabled) return;
    const dx = e.clientX - drag.start;
    if (Math.abs(dx) > 4) {
      angle = drag.angle + dx * 5 / e.currentTarget.clientWidth;
      dirty = true;
    }
  };
  $('ribbon').onpointercancel = () => { drag = null; };
  $('ribbon').onpointerup = e => {
    if (!drag || !e.isPrimary) return;
    if (Math.hypot(e.clientX-drag.start,e.clientY-drag.y) < 7) {
      const rect = e.currentTarget.getBoundingClientRect();
      let min = 30, hit;
      for (const d of dots) {
        const r = Math.hypot(d.x+rect.left-e.clientX, d.y+rect.top-e.clientY);
        if (r < min) { min = r; hit = d.p; }
      }
      choose(hit);
    }
    drag = null;
  };
  $('ribbon').onkeydown = e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); angle += e.key === 'ArrowRight' ? .15 : -.15; dirty = true;
    }
  };
  $('highlights').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.key) { setMetric(b.dataset.key); choose(log().best[key]); }
    else choose(log().marks[Number(b.dataset.mark)]);
    if ($('scene').getBoundingClientRect().top < 0) $('scene').scrollIntoView({block:'start'});
  };

  // Orthografische Projektion. Die Höhe der farbigen Wand entspricht dem
  // gewählten Kanal, die Grundfläche den lokalen Ost-/Nordkoordinaten.
  function project(points, end, w, h, fraction) {
    const positioned = points.filter(p => p.east != null);
    const origin = positioned[0];
    const route = positioned.some(p => Math.hypot(p.east-origin.east,p.north-origin.north) >= 3);
    const list = route ? positioned : points;
    const a = spatial && route ? angle : 0, c = Math.cos(a), s = Math.sin(a);
    const tilt = spatial ? .65 : 1;
    const lift = route ? (spatial ? h*.31 : 0) : h*.66;
    let x0=Infinity, x1=-Infinity, y0=Infinity, y1=-Infinity;
    const data = list.map(p => {
      const x = route ? p.east*c + p.north*s : p.t;
      const y = route ? p.east*s - p.north*c : 0;
      x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
      return {p,x,y,r:fraction(p)};
    });
    const k = route ? Math.min((w-76)/Math.max(x1-x0,6),(h-55-lift)/Math.max((y1-y0)*tilt,6)) : (w-72)/Math.max(1,end);
    for (const d of data) {
      d.x = route ? w/2+(d.x-(x0+x1)/2)*k : 36+d.x*k;
      d.floor = route ? (h+lift)/2+(d.y-(y0+y1)/2)*k*tilt : h*.84;
      d.y = d.floor - (d.r != null && lift ? (0.08+.92*d.r)*lift : 0);
    }
    return { data, route, a, tilt, k, lift };
  }

  function grid(x,w,h,a,tilt,k,route) {
    const c = Math.cos(a), s = Math.sin(a);
    const fade = x.createRadialGradient(w/2,h/2,0,w/2,h/2,w*.56);
    fade.addColorStop(0,'#4261809c'); fade.addColorStop(.65,'#35547164'); fade.addColorStop(1,'#35547100');
    x.strokeStyle = fade; x.lineWidth = .7;
    const size = Math.max(w,h)/tilt, step = Math.max(22,w/20);
    x.beginPath();
    for (let j = -Math.ceil(size/step); j <= Math.ceil(size/step); j++) {
      const v = j*step;
      x.moveTo(w/2+v*c-size*s,h*.55+(v*s+size*c)*tilt);
      x.lineTo(w/2+v*c+size*s,h*.55+(v*s-size*c)*tilt);
      x.moveTo(w/2+v*s-size*c,h*.55+(-v*c-size*s)*tilt);
      x.lineTo(w/2+v*s+size*c,h*.55+(-v*c+size*s)*tilt);
    }
    x.stroke();
    if (!route) return;
    x.save(); x.translate(w-39,39);
    x.lineWidth=1; x.strokeStyle='#40566b'; x.beginPath(); x.arc(0,0,15,0,Math.PI*2); x.stroke();
    const north = Math.atan2(s, c*tilt);
    x.rotate(north);
    x.fillStyle='#cedce9'; x.beginPath(); x.moveTo(0,-10); x.lineTo(-5,7); x.lineTo(0,4); x.lineTo(5,7); x.fill();
    x.restore();
    x.fillStyle='#a5b8c8'; x.font='600 10px system-ui'; x.textAlign='center';
    x.fillText('N',w-39+24*Math.sin(north),42-24*Math.cos(north));
    const target = 55/k, power = 10**Math.floor(Math.log10(target));
    const metres = [5,2,1].map(n=>n*power).find(n=>n<=target) || power;
    x.fillRect(22,h-14,metres*k,1); x.fillRect(22,h-17,1,6); x.fillRect(22+metres*k,h-17,1,6);
    x.textAlign='left'; x.fillText(metres>=1000?fmt(metres/1000,1)+' km':fmt(metres,metres<1?1:0)+' m',22,h-20);
  }

  // Zahl der Wandsegmente auf kleinen Displays begrenzen. Je Gruppe Minimum
  // und Maximum in zeitlicher Reihenfolge und den ausgewählten Punkt erhalten.
  function forDisplay(points,p,w) {
    const stride=Math.ceil(points.length/Math.max(500,w));
    if (stride<=2) return points;
    const keep=new Set([points[0],points.at(-1),p]);
    for (let i=0;i<points.length;i+=stride) {
      let low=null, high=null;
      for (let j=i;j<Math.min(i+stride,points.length);j++) {
        const q=points[j];
        if (q[key]==null) { keep.add(q); continue; }
        if (!low || q[key]<low[key]) low=q;
        if (!high || q[key]>high[key]) high=q;
      }
      keep.add(low);keep.add(high);
    }
    return points.filter(q=>keep.has(q));
  }
  function drawScene(points, end, p, fraction) {
    const [x,w,h] = prep($('ribbon'));
    const { data, route, a, tilt, k, lift } = project(forDisplay(points,p,w),end,w,h,fraction);
    dots = data;
    const has = data.some(d=>d.r!=null);
    text('sceneTitle',route?'Bewegungsspur':'Zeitprofil');
    $('align').disabled = !route || !spatial;
    $('projection').hidden = !route;
    $('align').hidden = !route;
    text('gesture',route && spatial?'Ziehen zum Drehen':'Punkt antippen');
    text('noData',!data.length?'Warte auf Bewegungssensoren …':has?'':key==='cad'?'Noch kein Schrittrhythmus erkannt':key==='spin'?'Keine Drehrate verfügbar':'Für diesen Wert fehlen GPS-Daten');
    grid(x,w,h,a,tilt,k,route);
    if (!has) return route;
    const width = w>520 ? 3.6 : 2.8;
    const segments = [];
    for (let i=1;i<data.length;i++) {
      const u=data[i-1], v=data[i];
      if (u.r==null || v.r==null) continue;
      const col=color((u.r+v.r)/2);
      segments.push({u,v,col,z:u.floor+v.floor});
    }
    if (route && lift) segments.sort((a,b)=>a.z-b.z);
    x.lineCap='round'; x.lineJoin='round';
    if (lift) {
      for (const {u,v,col} of segments) {
        const gradient=x.createLinearGradient(0,Math.min(u.y,v.y),0,Math.max(u.floor,v.floor));
        gradient.addColorStop(0,col+'ba'); gradient.addColorStop(1,col+'13');
        x.beginPath(); x.moveTo(u.x,u.floor); x.lineTo(u.x,u.y); x.lineTo(v.x,v.y); x.lineTo(v.x,v.floor);
        x.fillStyle=gradient; x.fill();
        x.lineWidth=.8; x.strokeStyle=col+'4d';
        x.beginPath(); x.moveTo(v.x,v.floor); x.lineTo(v.x,v.y); x.lineTo(u.x,u.y); x.stroke();
        x.strokeStyle=col+'86'; x.beginPath(); x.moveTo(u.x,u.floor); x.lineTo(v.x,v.floor); x.stroke();
      }
    }
    for (const [size,alpha] of [[width*3.4,'18'],[width,'ff']]) {
      x.lineWidth=size;
      for (const {u,v,col} of segments) {
        if (route && !v.p.gps && alpha==='18') continue;
        x.strokeStyle=col+(route && !v.p.gps?'88':alpha);
        x.beginPath(); x.moveTo(u.x,u.y); x.lineTo(v.x,v.y); x.stroke();
      }
    }
    const first=data[0];
    x.lineWidth=2; x.strokeStyle='#f0f8ff'; x.fillStyle='#0c1521';
    x.beginPath(); x.arc(first.x,first.y,4,0,Math.PI*2); x.fill(); x.stroke();
    if (p && (!route || p.east!=null)) {
      const d=data.reduce((a,b)=>Math.abs(a.p.t-p.t)<Math.abs(b.p.t-p.t)?a:b);
      if (d.r!=null) {
        x.strokeStyle='#ffffffaa'; x.lineWidth=1.5; x.setLineDash([2,3]);
        x.beginPath(); x.moveTo(d.x,d.floor); x.lineTo(d.x,d.y); x.stroke(); x.setLineDash([]);
        const halo=x.createRadialGradient(d.x,d.y,0,d.x,d.y,20);
        halo.addColorStop(0,'#ffffffaa'); halo.addColorStop(1,'#ffffff00');
        x.fillStyle=halo; x.fillRect(d.x-20,d.y-20,40,40);
        x.beginPath(); x.arc(d.x,d.y,7,0,Math.PI*2); x.fillStyle='#fff'; x.fill();
        x.strokeStyle='#0c1625'; x.lineWidth=2; x.stroke();
        x.beginPath(); x.arc(d.x,d.y,3,0,Math.PI*2); x.fillStyle=color(d.r); x.fill();
      }
    }
    return route;
  }

  function drawProfile(points, end, p, fraction) {
    const [x,w,h]=prep($('profile'));
    const X = t => 8+(w-16)*clamp01(t/(end||1));
    const Y = r => h-8-r*(h-17);
    x.lineWidth=1; x.strokeStyle='#283649'; x.beginPath();
    for (const j of [0,.5,1]) { x.moveTo(8,Y(j)); x.lineTo(w-8,Y(j)); }
    x.stroke();
    const g=x.createLinearGradient(0,Y(0),0,Y(1));
    palette.forEach((c,i)=>g.addColorStop(i/4,c));
    x.strokeStyle=g; x.fillStyle=g; x.lineWidth=1.7; x.lineJoin='round';
    x.beginPath();
    let pen=false;
    for (const q of points) {
      const r=fraction(q);
      if (r==null) { pen=false; continue; }
      const xx=X(q.t), yy=Y(r);
      if (pen) x.lineTo(xx,yy); else x.moveTo(xx,yy);
      x.globalAlpha=.16; x.fillRect(xx,yy,Math.max(1,(w-16)/points.length),Y(0)-yy); x.globalAlpha=1;
      pen=true;
    }
    x.stroke();
    for (const {t} of log().marks) {
      x.fillStyle='#ffd38e'; x.beginPath(); x.moveTo(X(t),9); x.lineTo(X(t)-4,1); x.lineTo(X(t)+4,1); x.fill();
    }
    if (!p) return;
    const r=fraction(p), px=X(p.t);
    x.fillStyle='#fff'; x.fillRect(px-.75,2,1.5,h-3);
    if (r!=null) { x.beginPath(); x.arc(px,Y(r),4.5,0,Math.PI*2); x.fill(); }
  }

  const peakLabels = {
    g:['Stärkster Impuls','#ff7883'], speed:['Höchsttempo','#43e7c2'], alt:['Höchster Punkt','#49cdff'],
    cad:['Höchster Takt','#ffc15c'], spin:['Schnellste Drehung','#9f93ff']
  };
  function details(p, series, route) {
    const { best } = series;
    const live = A.mode === 'live' || A.mode === 'demo';
    $('follow').hidden = !(selected && live);
    $('source').hidden = !$('follow').hidden;
    text('momentName',selected ? 'Bei '+time(p.t) : A.mode==='idle'?'Beispielrunde':'Messwerte');
    text('source',A.mode==='idle'?'Simuliert':p?.state || 'Messung');
    const cells = [
      ['Strecke',p?.east!=null ? distT(p.dist) : '–'],
      ['Tempo',unit(p?.speed,'speed')],['Höhe',unit(p?.alt,'alt')],
      ['Schritte',fmt(p?.steps)],['Takt',unit(p?.cad,'cad')],['Drehrate',unit(p?.spin,'spin')]
    ];
    const html = cells.map(([label,val])=>{
      const [n,u='']=val.split(' ');
      return '<div><b>'+n+' <small>'+u+'</small></b><span>'+label+'</span></div>';
    }).join('');
    updateHTML('values',html);
    const gps = p?.east!=null ? p.gps?'GPS-gestützt':'Position geschätzt' : A.play?'Ohne Position':A.gpsHint || 'Ohne Position';
    const note=route ? (spatial?'Farbe und Profilhöhe zeigen ':'Die Farbe zeigt ')+metrics[key].label+'.' : 'Das Profil zeigt den Verlauf über die Zeit.';
    text('locationHint',gps+' · '+note);
    let events='';
    for (const [k,[label,col]] of Object.entries(peakLabels)) {
      const q=best[k];
      if (!q || (k!=='alt' && q[k]<=0)) continue;
      events+='<button data-key="'+k+'"><i style="--dot:'+col+'"></i>'+label+'<span>'+unit(q[k],k)+'</span><small>'+hms(q.t)+'</small></button>';
    }
    updateHTML('peaks',events);
    renderMarks(series.marks);
    text('peakHint',!events && !p?'Sammelt Messwerte …':A.play?'Auswahl pausiert alle Instrumente am Messzeitpunkt.':
      live?'Setze zwei Marken, um einen Abschnitt zu messen. Mit jeder weiteren Marke kommt ein Vergleich hinzu.':'Wähle ein Highlight oder ziehe über den Verlauf.');
  }
  let markerList, renderedCount;
  function renderMarks(marks) {
    if (markerList===marks && renderedCount===marks.length) return;
    markerList=marks; renderedCount=marks.length;
    updateHTML('markers',marks.map(({t},i)=>'<button data-mark="'+i+'"><i style="--dot:#ffd38e"></i>Marke '+(i+1)+'<span>'+time(t)+'</span></button>').join(''));
    const parts=marks.slice(1).map(p=>p.interval).filter(Boolean);
    $('intervals').hidden=!parts.length;
    if (!parts.length) return;
    const max=parts.reduce((m,p)=>Math.max(m,p.rms),.001);
    updateHTML('compare',parts.map((p,i)=>{
      const length=p.distance==null?'':' · '+distT(p.distance);
      return '<div><b>Marke '+(i+1)+' – '+(i+2)+'</b><span>'+fmt(p.rms,2)+' m/s² RMS</span>'+
        '<div><i style="width:'+100*p.rms/max+'%"></i></div><small>'+time(p.duration)+length+' · '+fmt(p.steps)+' Schritte · '+unit(p.peak,'g')+' Spitze</small></div>';
    }).join(''));
  }
  function updateHTML(id,value) {
    const el=$(id);
    if (el._html===value) return;
    el._html=value;
    // Bei laufender Messung weder Fokus noch eine begonnene Berührung verlieren.
    if (id==='peaks' && el.childElementCount) {
      const fragment=document.createElement('div');
      fragment.innerHTML=value;
      if (fragment.childElementCount===el.childElementCount) {
        for (let i=0;i<el.childElementCount;i++) {
          const b=el.children[i], next=fragment.children[i];
          if (b.dataset.key!==next.dataset.key) { el.innerHTML=value; return; }
          b.querySelector('span').textContent=next.querySelector('span').textContent;
          b.querySelector('small').textContent=next.querySelector('small').textContent;
        }
        return;
      }
    }
    el.innerHTML=value;
  }
  function trail() {
    const series=log(), {points,end,best}=series;
    const p=selected || (A.play ? nearest(points,A.play.t) : points.at(-1));
    toggle('channel','key',key);
    toggle('projection','map',spatial?'3':'2');
    const samples=points.slice();
    for (const q of [best[key],p]) {
      if (!q || samples.includes(q)) continue;
      const i=samples.findIndex(v=>v.t>q.t);
      samples.splice(i<0?samples.length:i,0,q);
    }
    const meta=metrics[key];
    let lo=0, hi=best[key]?.[key] ?? 0;
    if (key==='alt' && best.alt) {
      lo=hi;
      for (const q of samples) if (q.alt!=null) lo=Math.min(lo,q.alt);
    }
    hi=Math.max(hi,lo+meta.minSpan);
    const fraction = q => q[key]==null ? null : clamp01((q[key]-lo)/(hi-lo));
    text('scaleLow',number(lo,key)); text('scaleHigh',unit(hi,key));
    text('chartTitle',meta.label); text('chartValue',unit(p?.[key],key));
    text('nowAt',p ? time(p.t) : '–'); text('until',hms(end));
    $('cursor').max=String(end||1);
    $('cursor').disabled=!points.length;
    $('cursor').value=String(p?.t || 0);
    $('cursor').setAttribute('aria-valuetext',time(p?.t || 0)+' · '+unit(p?.[key],key));
    const route=drawScene(samples,end,p,fraction);
    drawProfile(samples,end,p,fraction);
    details(p,series,route);
  }

  function probe(e) {
    const rect=$('water').getBoundingClientRect();
    waterPick = { x:clamp01((e.clientX-rect.left-42)/(rect.width-51)),
      y:clamp01(1-(e.clientY-14)/(rect.height-40)) };
    dirty=true;
  }
  $('water').onpointerdown = e => { e.currentTarget.setPointerCapture(e.pointerId); probe(e); };
  $('water').onpointermove = e => { if (e.buttons) probe(e); };
  $('water').onkeydown = e => {
    if (e.key==='Escape') waterPick=null;
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const p=waterPick || {x:1,y:.5};
      waterPick={x:clamp01(p.x+(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0)/96),
        y:clamp01(p.y+(e.key==='ArrowUp'?1:e.key==='ArrowDown'?-1:0)/128)};
    }
    dirty=true;
  };
  function waterfall(s) {
    const [x,w,h]=prep($('water')), W=w-51, H=h-40, z=s.water;
    const maxHz=Math.max(5,Math.round((s.hz||60)/10)*5);
    const end=s.anaT, X=i=>42+W*i/96, Y=f=>14+H*(1-f/maxHz);
    for (let i=0;i<96;i++) {
      const j=Telemetry.spectrumAt(z,end-(95-i)/4);
      if (j<0) continue;
      const df=z.hz[j]/(2*Telemetry.bins);
      for (let k=1;k<Telemetry.bins && k*df<=maxHz;k++) {
        const amp=z.amp[j*Telemetry.bins+k];
        x.fillStyle=heat[Math.round(clamp01((Math.log10(Math.max(amp,.001))+3)/4)*255)];
        x.fillRect(X(i),Y(k*df),W/96+.5,H*df/maxHz+.6);
      }
    }
    x.font='11px system-ui'; x.textBaseline='middle'; x.textAlign='right';
    for (let i=0;i<=4;i++) {
      const hz=i*maxHz/4, y=Y(hz);
      x.fillStyle='#a5b8c8'; x.fillText(fmt(hz,hz%1?1:0)+(i===4?' Hz':''),36,y);
      x.fillStyle='#a5b8c828'; x.fillRect(42,y,W,1);
      x.textAlign='center'; x.fillStyle='#a5b8c8';
      x.fillText(i===4?'0 s':'−'+(24-i*6),X(i*24),h-9); x.textAlign='right';
    }
    let label=s.specOK?'Stärkste Frequenz · '+fmt(s.fdom,1)+' Hz':'Sammelt Daten für die erste FFT …';
    if (waterPick) {
      const {x:u,y:v}=waterPick;
      const j=Telemetry.spectrumAt(z,end-(95-Math.min(95,Math.floor(u*96)))/4);
      x.fillStyle='#ffffffda'; x.fillRect(X(u*96),14,1,H); x.fillRect(42,Y(maxHz*v),W,1);
      const df=z.hz[j]/(2*Telemetry.bins), k=Math.ceil(v*maxHz/df);
      label=j<0 || k<1 || k>=Telemetry.bins?'Hier liegt kein Messwert vor.':
        '−'+fmt(end-z.time[j],1)+' s · '+fmt(k*df,2)+' Hz · '+fmt(z.amp[j*Telemetry.bins+k],3)+' m/s²';
    }
    text('waterRead',label);
  }
  function tick(now) {
    if (view!=='trail' && view!=='frequency') return;
    if (!dirty && now-lastDraw<125) return;
    const s=state();
    const sig=view==='trail'?[log().count,Math.floor(log().end*5),Math.floor((A.play?.t||0)*5),log().marks.length,A.gpsHint].join('/') : s.peakV;
    if (dirty || sig!==signature) {
      if (view==='trail') trail(); else waterfall(s);
      signature=sig;
    }
    dirty=false; lastDraw=now;
  }
  return { show, reset, choose, tick, get view(){return view;},
    follow(){selected=null;dirty=true;}, invalidate(){dirty=true;} };
}
