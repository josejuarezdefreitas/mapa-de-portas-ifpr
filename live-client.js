import {MAP_ORIGIN,COLLECTOR_ORIGIN,validSnapshot,livePort,collectionStats,acceptBridgeMessage,describeLive} from './live-model.js';
export {describeLive};
let snapshot=null,readData=()=>({}),afterPaint=()=>{},peer=null,session='',busy=false,attached=false,local=false,openedAt=0,remoteReady=false;
const macText=m=>{const s=String(m||'').replace(/[^a-f0-9]/gi,'');return s.length===12?s.match(/.{2}/g).join(':').toUpperCase():String(m||'');};
function add(parent,tag,text,cls=''){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;parent.append(el);return el;}
function hint(text){const el=document.getElementById('live-help');if(el)el.textContent=text;}
export function liveSearchText(ip,number){
  const p=livePort(snapshot,ip,number);if(p?.link!=='up')return '';
  return [...(p.macs||[]).flatMap(m=>[m,macText(m)]),...(p.neighbors||[]).flatMap(n=>[n.name,n.description,n.mac,macText(n.mac),n.remotePort]),...(p.endpoints||[]).flatMap(e=>(e.identities||[]).flatMap(i=>[i.name,i.ip,i.model]))].filter(Boolean).join(' ');
}
function renderReadings(){
  const root=document.getElementById('live-table');if(!root)return;
  const opened=new Set([...root.querySelectorAll('details[data-ip][open]')].map(e=>e.dataset.ip));root.replaceChildren();
  for(const sw of snapshot?.switches||[]){
    const details=add(root,'details',undefined,'live-switch');details.dataset.ip=sw.ip;details.open=opened.has(sw.ip);
    const title=add(details,'summary');add(title,'strong',sw.name||sw.ip);add(title,'span',sw.ip+' · '+(sw.status==='ok'?Object.keys(sw.ports||{}).length+' portas':sw.message||'Leitura pendente'));
    if(sw.status!=='ok'){add(details,'p',sw.message||'Leitura pendente','live-note');continue;}
    for(const warning of sw.warnings||[])add(details,'p',warning,'live-warning');
    const wrap=add(details,'div',undefined,'live-table-scroll'),table=add(wrap,'table');
    const head=add(table,'thead'),hr=add(head,'tr');for(const label of ['Porta','Link observado','Equipamentos e endereços'])add(hr,'th',label);
    const body=add(table,'tbody');
    for(const p0 of Object.values(sw.ports||{})){
      const p=livePort(snapshot,sw.ip,p0.number),row=add(body,'tr');add(row,'th',String(p0.number));add(row,'td',describeLive(p),'live-'+(p?.link||'unknown'));
      const data=add(row,'td');if(p?.link!=='up')continue;
      for(const n of p.neighbors||[])add(data,'p','LLDP: '+(n.name||macText(n.mac)||'Vizinho sem nome')+' · porta remota '+(n.remotePort||'não informada'));
      for(const e of p.endpoints||[]){
        add(data,'p',macText(e.mac));for(const i of e.identities||[])add(data,'small',[i.name,i.ip,i.model,i.source].filter(Boolean).join(' · '));
      }
      if(p.shared)add(data,'small','MACs alcançáveis por esta porta; pode haver outro switch, AP ou telefone no caminho.');
    }
  }
}
function paint(){
  const state=document.getElementById('live-state');if(!state)return;
  const stats=collectionStats(snapshot),summary=document.getElementById('live-summary');summary.replaceChildren();
  state.textContent=snapshot?(stats.fresh?'Leitura automática conectada':'Leitura automática desatualizada'):'Leitura automática desconectada';
  state.dataset.state=stats.fresh?'connected':'waiting';
  if(snapshot){
    for(const [label,value] of [['Switches com leitura',stats.active+'/'+stats.total],['Portas monitoradas',stats.ports],['Links conectados',stats.up]]){const item=add(summary,'div',undefined,'live-metric');add(item,'strong',String(value));add(item,'span',label);}
    add(summary,'p','Última coleta: '+new Date(snapshot.observedAt).toLocaleString('pt-BR'),'live-collected');
  }
  document.querySelectorAll('.live-observed').forEach(e=>e.remove());
  const data=readData();
  for(const card of document.querySelectorAll('.switch-device')){
    const sw=data[card.dataset.switchId];if(!sw)continue;
    for(const button of card.querySelectorAll('.port[data-port-id]')){
      const p=livePort(snapshot,sw.ip,button.dataset.portId);if(!p)continue;
      const badge=add(button,'span',describeLive(p),'live-observed live-'+p.link);
      if(p.link==='up'){
        const neighbor=p.neighbors?.[0],names=(p.endpoints||[]).flatMap(e=>e.identities||[]).map(i=>i.name).filter(Boolean);
        const label=neighbor?.name||(!p.shared?names[0]:'')||(!p.shared&&p.macs?.[0]?macText(p.macs[0]):'');
        if(label)add(badge,'span',label);badge.title=liveSearchText(sw.ip,button.dataset.portId);
      }
    }
  }
  const details=document.getElementById('live-details');if(details?.open)renderReadings();
  afterPaint();
}
export function paintLiveMap(){paint();}
function disconnect(){
  if(peer&&!peer.closed)peer.postMessage({type:'ifpr:disconnect',session},COLLECTOR_ORIGIN);
  peer=null;session='';snapshot=null;openedAt=0;remoteReady=false;hint('O cadastro continua disponível. Conecte o coletor para consultar os links e equipamentos observados.');paint();
}
async function readLocal(){
  if(busy)return;busy=true;
  try{const response=await fetch('/api/telemetry',{cache:'no-store'});if(!response.ok)throw new Error();const value=await response.json();if(!validSnapshot(value))throw new Error();snapshot=value;hint('Dados deste coletor local. Cadastros manuais e leitura automática aparecem separadamente.');}
  catch{snapshot=null;hint('Coletor indisponível. Inicie o coletor neste Windows pelo arquivo iniciar.cmd.');}
  finally{busy=false;paint();}
}
function connect(){
  disconnect();const bytes=crypto.getRandomValues(new Uint8Array(16));session=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  peer=window.open(COLLECTOR_ORIGIN+'/bridge.html#session='+session,'ifpr-coletor-'+session,'popup,width=560,height=620');
  if(!peer){session='';hint('O navegador bloqueou a janela. Permita a abertura e clique em Conectar coletor novamente.');return;}
  openedAt=Date.now();
  hint('Na janela do coletor, permita a leitura para esta sessão. Mantenha essa janela aberta.');
}
export function attachLiveMap(getData,onPaint=()=>{}){
  if(attached)return;attached=true;readData=getData;afterPaint=onPaint;
  local=location.origin===COLLECTOR_ORIGIN;
  const panel=document.createElement('section');panel.className='live-panel';panel.setAttribute('aria-label','Leitura automática das portas');
  const top=add(panel,'div',undefined,'live-heading');const heading=add(top,'div');add(heading,'span','MONITORAMENTO PRIVADO','eyebrow');add(heading,'h2','O que está conectado agora');
  const actions=add(top,'div',undefined,'live-actions');
  if(!local){const connectButton=add(actions,'button','Conectar coletor');connectButton.type='button';connectButton.addEventListener('click',connect);const stop=add(actions,'button','Desconectar','live-secondary');stop.type='button';stop.addEventListener('click',disconnect);}
  const state=add(panel,'p','Leitura automática desconectada');state.id='live-state';state.setAttribute('role','status');
  const help=add(panel,'p',local?'Consultando o coletor deste Windows…':'Conecte o coletor deste Windows para reconhecer os equipamentos. A janela de conexão deve ficar aberta.','live-help');help.id='live-help';
  const summary=add(panel,'div',undefined,'live-summary');summary.id='live-summary';
  add(panel,'p','Os dados da coleta ficam nesta sessão do navegador. Eles não são enviados ao GitHub nem gravados nos cadastros. Link físico e MAC aprendido não garantem ligação direta a um único equipamento.','live-note');
  const details=add(panel,'details');details.id='live-details';add(details,'summary','Ver leitura automática por switch e porta');const table=add(details,'div');table.id='live-table';details.addEventListener('toggle',()=>{if(details.open)renderReadings();});
  document.querySelector('main').prepend(panel);
  if(local){readLocal();setInterval(readLocal,5000);return;}
  if(location.origin!==MAP_ORIGIN){hint('A conexão privada está disponível no painel oficial ou no coletor local.');actions.replaceChildren();return;}
  window.addEventListener('message',event=>{
    if(!acceptBridgeMessage(event,peer,session,COLLECTOR_ORIGIN))return;
    if(event.data.type==='ifpr:ready'){remoteReady=true;peer.postMessage({type:'ifpr:hello',session},COLLECTOR_ORIGIN);}
    else if(event.data.type==='ifpr:snapshot'&&validSnapshot(event.data.snapshot)){snapshot=event.data.snapshot;hint('Conectado ao coletor deste Windows. Mantenha a janela da conexão aberta.');paint();}
    else if(event.data.type==='ifpr:error'){snapshot=null;hint('O coletor não respondeu. Confira se ele está em execução neste Windows.');paint();}
    else if(event.data.type==='ifpr:disconnected')disconnect();
  });
  setInterval(()=>{
    if(peer?.closed){disconnect();return;}
    if(peer&&!remoteReady&&Date.now()-openedAt>15000)hint('A janela do coletor não respondeu. Inicie o coletor neste Windows e clique em Conectar coletor novamente.');
    if(peer)peer.postMessage({type:'ifpr:heartbeat',session},COLLECTOR_ORIGIN);
    paint();
  },5000);
  const resume=()=>{if(peer&&!peer.closed)peer.postMessage({type:'ifpr:heartbeat',session},COLLECTOR_ORIGIN);};
  window.addEventListener('focus',resume);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume();});
  window.addEventListener('pagehide',disconnect);
}
