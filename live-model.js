// Shared display/protocol rules. No credentials or collected network data here.
export const MAP_ORIGIN='https://josejuarezdefreitas.github.io';
export const COLLECTOR_ORIGIN='http://127.0.0.1:8795';
export const MAX_AGE=90000;
export function freshTime(value,now=Date.now()) {
  return Number.isFinite(value)&&value>0&&now-value<=MAX_AGE&&value<=now+5000;
}
export function validSnapshot(value) {
  return !!value&&Number.isFinite(value.observedAt)&&value.observedAt>0&&Array.isArray(value.switches)&&value.switches.length<=64&&value.switches.every(s=>s&&typeof s.ip==='string'&&typeof s.status==='string'&&(!s.ports||(typeof s.ports==='object'&&!Array.isArray(s.ports))));
}
export function livePort(snapshot,ip,number,now=Date.now()) {
  const sw=snapshot?.switches?.find(s=>s.ip===ip),p=sw?.ports?.[number];
  if(!p)return null;
  if(sw.status!=='ok'||!freshTime(snapshot.observedAt,now)||!freshTime(p.observedAt,now))return {...p,link:'stale'};
  return p;
}
export function collectionStats(snapshot,now=Date.now()) {
  const fresh=validSnapshot(snapshot)&&freshTime(snapshot.observedAt,now);
  const active=fresh?snapshot.switches.filter(s=>s.status==='ok'):[];
  return {fresh,total:snapshot?.switches?.length||0,active:active.length,ports:active.reduce((n,s)=>n+Object.keys(s.ports||{}).length,0),up:active.reduce((n,s)=>n+Object.values(s.ports||{}).filter(p=>p.link==='up'&&freshTime(p.observedAt,now)).length,0)};
}
export function acceptBridgeMessage(event,peer,session,origin) {
  return !!peer&&event.source===peer&&event.origin===origin&&typeof session==='string'&&/^[a-f0-9]{32}$/.test(session)&&event.data?.session===session;
}
export function describeLive(p){
  if(!p)return 'Sem leitura desta porta';
  if(p.link==='stale')return 'Leitura desatualizada';
  if(p.link==='down')return 'Link desconectado';
  if(p.link!=='up')return 'Link desconhecido';
  return 'Link conectado · '+(p.macs||[]).length+' MAC'+((p.macs||[]).length===1?'':'s')+(p.shared?' · enlace compartilhado':'');
}
