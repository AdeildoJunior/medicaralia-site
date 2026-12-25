/* Busca em memória. Toda operação de agenda usa exclusivamente o catálogo fictício. */
(function(M){
'use strict';
const $=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s)), esc=M.esc, slug=M.slugify;
const plans=['Plano Horizonte (exemplo)','Plano Jardim (exemplo)','Plano Lago (exemplo)'];
const examples={p002:[0,2],p003:[0],p004:[1],p006:[0,1],p007:[1,2],p011:[0],p012:[2],p013:[1],p015:[0,2],p016:[1,2]};
const aliases={'clinica-geral':'clínico geral','pediatria':'pediatra','cardiologia':'cardiologista','dermatologia':'dermatologista','ginecologia':'ginecologista obstetra','psicologia':'psicólogo psicóloga','nutricao':'nutricionista','neurologia':'neurologista','oftalmologia':'oftalmologista','psiquiatria':'psiquiatra','ortopedia':'ortopedista','fisioterapia':'fisioterapeuta','odontologia':'dentista','endocrinologia':'endocrinologista'};
const modes=['Presencial','Teleconsulta','Domiciliar'];
const issues=['Diabetes','Hipertensão','Cefaleia','Distúrbios do sono'];
const unique=arr=>Array.from(new Set(arr.filter(Boolean)));
const contains=(str,q)=>slug(str).includes(slug(q));
function insurance(p,demo=M.demo){return demo?(examples[p.id]||[]).map(i=>plans[i]):(p.convenios||[])}
function insuranceList(ps,demo){return ['Particular',...unique(ps.flatMap(p=>insurance(p,demo)))]}
function options(list){return list.map(x=>'<option>'+esc(x)+'</option>').join('')}
M.initials=n=>String(n).replace(/^Dra?\.\s*/,'').split(/\s+/).slice(0,2).map(x=>x[0]).join('');
function brasil(){return new Date(new Date().toLocaleString('en-US',{timeZone:'America/Sao_Paulo'}))}
function slots(p,f={}){
 const now=brasil(), out=[];
 for(let i=0;i<14;i++){
  const d=new Date(now); d.setDate(d.getDate()+i);
  const weekday=['dom','seg','ter','qua','qui','sex','sab'][d.getDay()];
  const date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  if(f.dia&&f.dia!==date)continue;
  for(const h of p.agenda?.[weekday]||[]){
   if(!i&&h<=now.toTimeString().slice(0,5))continue;
   if(f.turno&&f.turno!==(h<'12:00'?'Manhã':h<'18:00'?'Tarde':'Noite'))continue;
   out.push(date+'T'+h);
  }
 }
 return out.sort()
}
const fmt=t=>new Date(t).toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'short'})+' · '+t.slice(11);
const original=M.filtrar;
M.filtrar=function(ps,f={}){
 return original(ps,{...f,q:''}).filter(p=>{
  if(f.q&&!contains([p.nome,p.especialidade,p.cidade,p.bairro,p.descricao,aliases[p.especialidade_slug],...(p.servicos||[]),...(p.condicoes||[])].join(' '),f.q))return false;
  if(f.local&&!contains([p.bairro,p.cidade,p.estado].join(' '),f.local))return false;
  if(f.modo&&!(p.atendimento||[]).includes(f.modo))return false;
  if(f.plano&&(f.plano==='Particular'?p.preco_consulta==null:!insurance(p).includes(f.plano)))return false;
  if(f.preco&&(!p.preco_consulta||p.preco_consulta>Number(f.preco)))return false;
  return !(f.dia||f.turno)||slots(p,f).some(t=>!M.demo||!occupied(p,t));
 })
};
M.inicio=async function(base){
 const test=M.demo||!base.profissionais.length;
 const ps=M.demo||!test?base.profissionais:(await M.loadJSON('demo/profissionais.json'))?.profissionais||[];
 const specs=base.especialidades, places=unique(ps.map(p=>p.cidade)), services=unique(ps.flatMap(p=>p.servicos||[]));
 const plansNow=insuranceList(ps,test);
 const terms=$('#termo'),city=$('#local'),plan=$('#plano');
 let mode=modes[0],category=0,expanded=false;
 plan.insertAdjacentHTML('beforeend',options(plansNow));
 if(test){
  $('#todos').href=M.raiz+'profissionais/?demo=1';
  $('#contexto').innerHTML=M.demo?'Busca de demonstração · Nenhum horário será reservado.':'<b>Pré-lançamento</b> · Busca com perfis fictícios, sem agendamento real. <a href="profissionais/">Ver diretório oficial</a>';
 }
 function search(){
  let f=new URLSearchParams(), q=terms.value.trim(),place=city.value.trim();
  if(test)f.set('demo','1');
  if(mode==='Teleconsulta')f.set('online','1');else f.set('modo',mode);
  if(plan.value)f.set('plano',plan.value);
  let sp=specs.find(s=>slug(s.nome)===slug(q));
  if(sp){f.set('especialidade',sp.slug);q=''}
  const hash=new URLSearchParams();
  if(q)hash.set('q',q);
  if(mode!=='Teleconsulta'&&place){
   const p=ps.find(x=>slug(x.cidade)===slug(place)||slug(x.bairro)===slug(place));
   if(p){f.set('cidade',p.cidade_slug);if(slug(p.bairro)===slug(place))f.set('bairro',p.bairro)}
   else hash.set('local',place);
  }
  location.assign(M.raiz+'profissionais/?'+f+(hash.size?'#'+hash:''));
 }
 $('#buscar').onsubmit=e=>{e.preventDefault();search()};
 function choose(el,btn){el.forEach(x=>x.setAttribute('aria-pressed',String(x===btn)))}
 const tabs=all('.modes button');
 tabs.forEach((b,i)=>b.onclick=()=>{
  choose(tabs,b);mode=modes[i];$('#onde').hidden=i===1;$('.fields').classList.toggle('remote',i===1);
  if(i===1&&category===4)all('.categories button')[0].click();
  all('.categories button')[4].hidden=i===1;
 });
 function suggest(input,items){
  const list=document.getElementById(input.getAttribute('aria-controls'));
  let ix=-1,filtered=[];
  function close(){list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');ix=-1}
  function pick(n){input.value=filtered[n][0];close();if(input===terms&&mode!=='Teleconsulta')city.focus();else $('.go').focus()}
  function show(){
   close();filtered=items.filter(x=>contains(x.join(' '),input.value)).slice(0,8);
   if(!filtered.length)return;
   list.innerHTML=filtered.map(([v,t],i)=>'<div role="option" id="'+list.id+i+'" data-i="'+i+'"><span>'+esc(v)+'</span><small>'+esc(t)+'</small></div>').join('');
   list.hidden=false;input.setAttribute('aria-expanded','true')
  }
  list.onmousedown=e=>e.preventDefault();
  list.onclick=e=>{let b=e.target.closest('[data-i]');if(b)pick(+b.dataset.i)};
  input.onfocus=input.oninput=show;input.onblur=close;
  input.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();close();return}
   if(e.key==='Enter'&&ix>=0){e.preventDefault();pick(ix);return}
   if(!['ArrowDown','ArrowUp'].includes(e.key))return;
   e.preventDefault();if(list.hidden)show();if(list.hidden)return;
   ix=e.key==='ArrowDown'?(ix+1)%filtered.length:ix<=0?filtered.length-1:ix-1;
   Array.from(list.children).forEach((el,i)=>el.setAttribute('aria-selected',String(i===ix)));
   input.setAttribute('aria-activedescendant',list.children[ix].id);list.children[ix].scrollIntoView({block:'nearest'})
  }
 }
 suggest(terms,[...specs.map(x=>[x.nome,'Especialidade',aliases[x.slug]]),...services.map(x=>[x,'Serviço']),...(test?issues:unique(ps.flatMap(p=>p.condicoes||[]))).map(x=>[x,'Condição']),...ps.map(p=>[p.nome,test?'Perfil fictício':'Profissional'])]);
 suggest(city,[...places.map(x=>[x,'Cidade']),...ps.map(p=>[p.bairro,p.cidade])]);
 function draw(){
  const group=[specs.map(x=>x.nome),services,test?issues:unique(ps.flatMap(p=>p.condicoes||[])),plansNow,places][category];
  const box=$('#opcoes');box.replaceChildren();
  group.slice(0,expanded?group.length:8).forEach(x=>{
   const btn=document.createElement('button');btn.textContent=x;
   btn.onclick=()=>{
    if(category===3)plan.value=x;
    else if(category===4)city.value=x;
    else terms.value=x;
    search()
   };box.append(btn)
  });
  if(group.length>8){let b=document.createElement('button');b.className='more';b.textContent=expanded?'Mostrar menos':'Ver todos ('+group.length+')';b.onclick=()=>{expanded=!expanded;draw()};box.append(b)}
  if(!group.length)box.textContent='Ainda não há opções publicadas.'
 }
 const cats=all('.categories button');
 cats.forEach((b,i)=>b.onclick=()=>{choose(cats,b);category=i;expanded=false;draw()});draw()
};
M.extras=function(base,labels,f,el,render){
 const filters=$('.mk-filters'),toggle=$('#toggle');
 toggle.onclick=()=>{toggle.setAttribute('aria-expanded',String(filters.classList.toggle('open')))};
 $('#mapbutton').onclick=()=>el.abrirMapa.click();
 if(!M.demo&&!base.profissionais.length){
  filters.hidden=true;$('.compact').hidden=true;$('.mk-dir').classList.add('empty');return
 }
 const dates=unique(base.profissionais.flatMap(p=>slots(p).map(x=>x.slice(0,10)))).sort();
 const choices={modo:['Presencial','Domiciliar'],plano:insuranceList(base.profissionais,M.demo),preco:[100,150,200,250,300,400,500],turno:['Manhã','Tarde','Noite'],dia:dates};
 const box=$('#extras');
 Object.keys(labels).forEach(k=>{
  let html='<option value="">Qualquer</option>';
  if(k==='dia')html+=dates.map(t=>'<option value="'+t+'">'+fmt(t+'T12:00').split(' · ')[0]+'</option>').join('');
  else if(k!=='local')html+=options(choices[k]);
  box.insertAdjacentHTML('beforeend','<div class="mk-filter-group"><label for="ex-'+k+'">'+labels[k]+'</label>'+(k==='local'?'<input type="search" id="ex-local" maxlength="80" placeholder="Cidade, bairro ou UF">':'<select id="ex-'+k+'">'+html+'</select>')+'</div>');
  const ctrl=$('#ex-'+k);
  ctrl.onchange=()=>{
   // The active filter object can be reset by the directory.
   const active=M.current();
   active[k]=ctrl.value;
   if(k==='modo'&&ctrl.value){el.online.checked=active.online=false}
   if(k==='plano'&&ctrl.value==='Particular'){el.convenio.checked=active.convenio=false}
   render()
  }
 })
};
M.perfil=(p,f={})=>{
 let u=new URLSearchParams({p:p.slug});
 if(f.online||f.modo)u.set('modo',f.online?'Teleconsulta':f.modo);
 for(const k of ['dia','turno'])if(f[k])u.set(k,f[k]);
 return M.url('profissional/?'+u)
};
const key='medicaralia.demo.3';
let db={saved:[],bookings:[],ratings:{},blocked:[]},persistent=true;
if(M.demo)try{const stored=JSON.parse(localStorage.getItem(key));if(stored&&['saved','bookings','blocked'].every(k=>Array.isArray(stored[k]))&&stored.ratings)db=stored}catch{persistent=false}
function save(){try{localStorage.setItem(key,JSON.stringify(db))}catch{persistent=false}}
const btn=(act,name,id='',t='')=>'<button type="button" data-act="'+act+'" data-id="'+esc(id)+'" data-t="'+esc(t)+'">'+esc(name)+'</button>';
const fav=p=>btn('fav',db.saved.includes(p.id)?'Salvo ✓':'Salvar',p.id);
const occupied=(p,t)=>db.blocked.includes(p.id+t)||db.bookings.some(b=>b.time===t);
const profileFilter=()=>M.current?.()||{modo:M.qs('modo'),dia:M.qs('dia'),turno:M.qs('turno')};
M.acoes=function(p,f){
 if(!M.demo)return '';
 const next=slots(p,f).find(t=>!occupied(p,t));
 return '<div class="actions" data-actions="'+esc(p.id)+'">'+(next?btn('slot',fmt(next),p.id,next):'')+btn('agenda','Ver horários',p.id)+fav(p)+btn('area','Comparar salvos')+'</div>'
};
M.detalhes=p=>'<section class="mk-card"><h2>Agenda de demonstração</h2><p>Próximos 14 dias · Horário de Brasília</p>'+M.acoes(p,profileFilter())+
 '<p>'+esc(insurance(p).join(' · ')||'Particular')+'</p></section><section class="mk-card"><h2>Perguntas e opiniões</h2><p>Explore perguntas sobre este perfil e simule uma avaliação privada.</p><div class="actions">'+btn('questions','Perguntar sobre o atendimento',p.id)+btn('review','Avaliar perfil fictício',p.id)+'</div></section>';
M.slots=p=>slots(p);M.ocupado=(p,t)=>occupied(p,t);
let dlg,ps=[],editing=null;
const find=id=>ps.find(p=>p.id===id);
function show(title,body){
 if(!dlg){dlg=document.createElement('dialog');dlg.className='panel';dlg.setAttribute('aria-labelledby','panel-title');document.body.append(dlg);dlg.onclose=()=>{editing=null}}
 dlg.innerHTML='<button class="close" aria-label="Fechar" data-act="close">×</button><h2 id="panel-title">'+esc(title)+'</h2>'+body+(M.demo?'<p class="fine">Demonstração · Dados fictícios. '+(persistent?'Somente neste navegador.':'Armazenamento indisponível. Ao sair desta página, as alterações podem ser perdidas.')+'</p>':'');
 if(!dlg.open)dlg.showModal();dlg.scrollTop=0;dlg.querySelector('.close').focus()
}
function refresh(){
 all('[data-actions]').forEach(e=>{const p=find(e.dataset.actions);if(p)e.outerHTML=M.acoes(p,profileFilter())})
}
function area(msg=''){
 editing=null;
 if(!M.demo){show('Minha área','<p>O cadastro ainda está fechado. Na demonstração, você pode comparar favoritos e organizar horários fictícios sem informar dados pessoais.</p><a class="mk-btn mk-btn-primary" href="'+M.raiz+'profissionais/?demo=1">Explorar perfis fictícios</a>');return}
 const entries=db.saved.map(find).filter(Boolean);
 show('Minha área',(msg?'<p role="status" class="message">'+esc(msg)+'</p>':'')+
 '<h3>Consultas simuladas</h3>'+ (db.bookings.map(b=>{const p=find(b.id);return p?'<section><b>'+esc(p.nome)+'</b><p>'+esc(fmt(b.time)+' · '+b.mode)+'</p>'+btn('move','Remarcar',p.id,b.time)+btn('cancel','Cancelar simulação',p.id,b.time)+'</section>':''}).join('')||'<p>Você ainda não simulou uma consulta.</p>')+
 '<h3>Comparar favoritos</h3><div class="compare">'+(entries.map(p=>'<section><a href="'+M.perfil(p)+'"><b>'+esc(p.nome)+'</b></a><p>'+esc(p.especialidade)+'<br>'+esc(p.bairro)+' · '+esc(p.cidade)+'<br>'+esc(M.formatarPreco(p.preco_consulta))+'<br>'+esc(p.atendimento.join(', '))+'<br>'+esc(insurance(p).join(', ')||'Particular')+'</p>'+btn('agenda','Horários',p.id)+btn('remove','Remover',p.id)+'</section>').join('')||'<p>Use “Salvar” nos resultados para comparar valores e modalidades aqui.</p>')+'</div><p><a href="'+M.url('profissionais/')+'">Buscar profissionais →</a></p>'+btn('erase','Apagar dados da demonstração'))
}
function agenda(p,allDays=false){
 const times=slots(p,allDays?{}:profileFilter()).filter(t=>!occupied(p,t));
 show(editing?'Remarcar simulação':'Escolha um horário','<b>'+esc(p.nome)+'</b><p>Horário de Brasília · Próximos 14 dias</p>'+
 (unique(times.map(t=>t.slice(0,10))).map(d=>'<section><h3>'+esc(fmt(d+'T12:00').split(' · ')[0])+'</h3>'+times.filter(t=>t.startsWith(d)).map(t=>btn('slot',t.slice(11),p.id,t)).join('')+'</section>').join('')||'<p>Sem horários neste período.</p>')+(!allDays&&(profileFilter().dia||profileFilter().turno)?btn('all','Ver todas as datas',p.id):''))
}
function panel(p){
 p=p||ps[0];if(!p)return;
 const agendaProf=db.bookings.filter(b=>b.id===p.id);
 show('Painel profissional','<label for="selectprof">Perfil fictício</label><select id="selectprof">'+ps.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.nome)+'</option>').join('')+'</select>'+
 '<h3>Consultas simuladas</h3>'+(agendaProf.map(b=>'<section>'+esc(fmt(b.time)+' · '+b.mode)+btn('drop','Cancelar simulação',p.id,b.time)+'</section>').join('')||'<p>Nenhuma consulta simulada neste navegador.</p>')+
 '<h3>Disponibilidade</h3><p>Selecione um horário para bloquear ou liberar na demonstração.</p>'+slots(p).filter(t=>!agendaProf.some(b=>b.time===t)).map(t=>btn('block',(db.blocked.includes(p.id+t)?'Liberar ':'Bloquear ')+fmt(t),p.id,t)).join(''));
 $('#selectprof').value=p.id;$('#selectprof').onchange=e=>panel(find(e.target.value))
}
function toggle(arr,v){if(arr.includes(v))arr.splice(arr.indexOf(v),1);else arr.push(v)}
function act(a,id,t){
 const p=find(id);
 if(a==='area')return area();
 if(a==='close')return dlg.close();
 if(!M.demo)return;
 if(a==='erase')return show('Apagar a demonstração?', '<p>Favoritos, avaliações, bloqueios e horários simulados serão removidos deste navegador.</p>'+btn('clear','Apagar tudo')+btn('area','Voltar'));
 if(a==='clear'){db={saved:[],bookings:[],ratings:{},blocked:[]};save();refresh();return area()}
 if(!p)return;
 if(a==='fav'||a==='remove'){toggle(db.saved,id);save();refresh();if(a==='remove')area();return}
 if(a==='agenda'||a==='all')return agenda(p,a==='all');
 if(a==='move'){editing=t;return agenda(p,true)}
 if(['cancel','drop'].includes(a)){db.bookings=db.bookings.filter(b=>b.time!==t||b.id!==id);save();refresh();return a==='drop'?panel(p):area('Simulação cancelada.')}
 if(a==='block'){toggle(db.blocked,p.id+t);save();return panel(p)}
 if(a==='slot'){
  show('Simular consulta','<b>'+esc(p.nome)+'</b><p>'+esc(fmt(t))+' · Brasília</p><label for="modalidade">Atendimento</label><select id="modalidade">'+options(p.atendimento)+'</select><p>Consulta particular · '+esc(M.formatarPreco(p.preco_consulta))+'</p><p>Você não será cobrado. Nenhum horário real será reservado.</p>'+btn('confirm','Confirmar simulação',id,t)+btn('all','Outro horário',id));
  const f=profileFilter(),pref=f.online?'Teleconsulta':f.modo;
  if(p.atendimento.includes(pref))$('#modalidade').value=pref;return
 }
 if(a==='confirm'){
  if(!slots(p).includes(t)||occupied(p,t))return agenda(p,true);
  const mode=$('#modalidade').value;
  db.bookings=db.bookings.filter(b=>b.time!==editing);
  db.bookings.push({id,time:t,mode});db.bookings.sort((a,b)=>a.time.localeCompare(b.time));save();refresh();return area('Simulação salva. Nenhuma consulta real foi marcada.')
 }
 if(a==='review')return show('Avaliação de demonstração','<p>O perfil de '+esc(p.nome)+' ajudou na sua escolha? A nota fica privada e não é publicada.</p>'+[1,2,3,4,5].map(n=>btn('rate',n+(db.ratings[id]===n?' ✓':''),id,n)).join('')+'<p>1 · Pouco útil &nbsp; 5 · Muito útil</p>');
 if(a==='rate'){db.ratings[id]=+t;save();return show('Nota salva neste navegador','<p>Sua nota para este perfil fictício foi '+esc(t)+' de 5.</p>'+btn('review','Alterar nota',id))}
 if(a==='questions')return show('Sobre o atendimento','<p>Respostas com base no perfil fictício. Nenhuma pergunta será enviada.</p>'+[['Que serviços oferece?',p.servicos.join(', ')],['Como atende?',p.atendimento.join(', ')],['Onde fica?',p.bairro+', '+p.cidade],['Quais os convênios?',insurance(p).join(', ')||'Somente particular'],['Quais idiomas?',(p.idiomas||[]).join(', ')||'Não informado']].map(([q,r])=>'<details><summary>'+esc(q)+'</summary><p>'+esc(r)+'</p></details>').join('')+btn('agenda','Conferir agenda',p.id))
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-act],[data-area],#painel');if(!b)return;
 if(b.id==='painel'&&M.demo)e.preventDefault();
 if(M.demo&&!ps.length)ps=(await M.carregarBase()).profissionais;
 if(b.id==='painel'){if(M.demo){e.preventDefault();panel()}return}
 act(b.dataset.act||'area',b.dataset.id,b.dataset.t)
});
if(M.demo){
 document.documentElement.classList.add('demo');
 M.carregarBase().then(base=>{ps=base.profissionais;if($('#painel')&&location.hash==='#painel')panel();
  /* Horário escolhido na página inicial. */
  const h=location.hash.match(/^#horario=(\d{4}-\d\d-\d\dT\d\d:\d\d)$/),q=h&&ps.find(p=>p.slug===M.qs('p'));
  if(q&&slots(q).includes(h[1]))occupied(q,h[1])?agenda(q,true):act('slot',q.id,h[1])})
}
})(window.MK);
