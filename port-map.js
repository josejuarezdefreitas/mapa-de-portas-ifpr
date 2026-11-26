export const TYPE_LABELS = {
  computador: 'Computador', impressora: 'Impressora', servidor: 'Servidor',
  'access-point': 'Wi-Fi', roteador: 'Roteador', switch: 'Switch',
  'telefone-ip': 'Telefonia', camera: 'Câmera', outro: 'Outro', vazio: 'Sem cadastro'
};
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const normalizeMAC = value => String(value ?? '').toLowerCase().replace(/[^a-f0-9]/g, '');
export function normalizeIP(value) {
  const text = String(value ?? '').trim();
  const match = text.match(/^(?:https?:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/[^\s]*)?$/i);
  return match && match[1].split('.').every(x => +x <= 255) ? match[1].split('.').map(Number).join('.') : '';
}
const clean = value => typeof value === 'string' || typeof value === 'number' ? String(value).slice(0,2000).trim() : '';
export function isRegistered(port = {}) {
  return Boolean(port.deviceName || port.ipAddress || port.macAddress || port.deviceModel || port.notes ||
    (port.deviceType && port.deviceType !== 'vazio'));
}
export function safeURL(value) {
  try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
}
function inferType(row) {
  const text = `${row.identificacao || ''} ${row.nome || ''}`.toLowerCase();
  if (/impressora|laserjet|xerox/.test(text)) return 'impressora';
  if (/camera|câmera|hikvision/.test(text)) return 'camera';
  if (/opnsense|gateway/.test(text)) return 'roteador';
  if (/proxmox|papercut|servidor|unifi network|controlador unifi/.test(text)) return 'servidor';
  if (/computador/.test(text)) return 'computador';
  return '';
}
export function buildInventory(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Formato de inventário inválido.');
  const topology = input.topologia || input;
  const scan = input.inventario || input;
  const entries = [], links = [];
  const date = clean(topology.data || scan.data || input.data);
  const add = (item) => {
    const ip = normalizeIP(item.ip), mac = normalizeMAC(item.mac);
    if (!ip && mac.length !== 12) return;
    entries.push({ ...item, ip, mac: mac.length === 12 ? mac : '', date,
      name: clean(item.name), model: clean(item.model), type: TYPE_LABELS[item.type] ? item.type : '',
      source: clean(item.source), evidence: clean(item.evidence) });
  };
  for (const row of Array.isArray(topology.switches) ? topology.switches : []) {
    add({ip:row.ip,mac:row.mac,name:row.nome,model:row.modelo,type:'switch',source:row.fonte || 'Cadastro de switches',evidence:'Cadastrado; enlace e estado atual não verificados'});
  }
  for (const row of Array.isArray(topology.pontos_de_acesso) ? topology.pontos_de_acesso : []) {
    add({ip:row.ip,mac:row.mac,name:row.nome,model:row.modelo_exibido,type:'access-point',source:row.fonte || 'UniFi',evidence:`${row.estado || 'Observado'} no levantamento de ${date}; porta física pendente`});
  }
  for (const row of Array.isArray(scan.enderecos) ? scan.enderecos : []) {
    if (!row.resposta_observada) continue;
    add({ip:row.ip,mac:row.mac,name:row.identificacao,model:'',type:inferType(row),source:'Descoberta de rede',evidence:row.certeza || 'Endereço observado; porta física pendente'});
  }
  for (const row of Array.isArray(topology.firewall?.interfaces) ? topology.firewall.interfaces : []) {
    add({ip:row.ip,mac:'',name:`OPNsense · ${row.nome}`,model:'OPNsense',type:'roteador',source:topology.fontes?.opnsense || 'OPNsense',evidence:`Interface ${row.dispositivo} no levantamento de ${date}`});
  }
  for (const row of Array.isArray(topology.ligacoes_cadastradas) ? topology.ligacoes_cadastradas : []) {
    const switchIP = normalizeIP(row.origem), port = Number(row.porta);
    if (switchIP && Number.isInteger(port) && port > 0 && port <= 256) links.push({switchIP,port,target:normalizeIP(row.destino),name:clean(row.destino),note:clean(row.descricao),evidence:clean(row.tipo)});
  }
  if (!entries.length && !links.length) throw new Error('O arquivo não contém equipamentos ou ligações reconhecíveis.');
  if (entries.length > 20000 || links.length > 20000) throw new Error('Inventário grande demais.');
  return {entries,links,date};
}
export function duplicateIndex(data) {
  const ips = new Map(), macs = new Map();
  for (const [switchId, sw] of Object.entries(data)) for (const [portId, port] of Object.entries(sw.ports || {})) {
    if (!isRegistered(port)) continue;
    const item = {switchId,portId,name:sw.name || switchId};
    const ip = normalizeIP(port.ipAddress), mac = normalizeMAC(port.macAddress);
    for (const [key, map] of [[ip,ips],[mac.length === 12 ? mac : '',macs]]) {
      if (!key) continue; if (!map.has(key)) map.set(key,[]); map.get(key).push(item);
    }
  }
  return {ips,macs};
}
export function identifyPort(port, sw, number, inventory = {entries:[],links:[]}) {
  const ip=normalizeIP(port.ipAddress), mac=normalizeMAC(port.macAddress);
  const byMAC=mac.length === 12 ? inventory.entries.filter(r=>r.mac===mac) : [];
  const byIP=ip ? inventory.entries.filter(r=>r.ip===ip) : [];
  const link=inventory.links.find(r=>r.switchIP===normalizeIP(sw.ip) && r.port===Number(number));
  // A link conflict is never silently used to replace an existing endpoint.
  const linkConflict=Boolean(link?.target && ip && ip!==link.target);
  const linked = !ip && !mac && link?.target && !/divergente/i.test(link.evidence)
    ? inventory.entries.filter(r=>r.ip===link.target) : [];
  const candidates=byMAC.length ? byMAC : byIP.length ? byIP : linked;
  const identity=candidates[0] || null;
  const macConflict=Boolean(!byMAC.length && mac.length===12 && byIP.some(r=>r.mac && r.mac!==mac));
  const ipConflict=Boolean(byMAC.length && ip && byMAC.every(r=>r.ip && r.ip!==ip));
  const ambiguous=new Set(candidates.map(r=>r.mac).filter(Boolean)).size>1;
  const conflict=linkConflict || macConflict || ipConflict || ambiguous;
  const suggestions={};
  if(identity && !conflict) {
    if(!port.deviceName && identity.name && !identity.name.endsWith('…')) suggestions.deviceName=identity.name;
    if(!port.deviceModel && identity.model) suggestions.deviceModel=identity.model;
    if((!port.deviceType || port.deviceType==='vazio') && identity.type) suggestions.deviceType=identity.type;
    if(!port.ipAddress && identity.ip) suggestions.ipAddress=identity.ip;
    // A MAC can identify a gateway/VM interface, not necessarily the device's physical NIC.
    // Only fill the observed MAC when the IP already matches the observed endpoint.
    if(!port.macAddress && ip && identity.mac) suggestions.macAddress=identity.mac.match(/.{2}/g).join(':').toUpperCase();
  }
  return {identity,link,suggestions,conflict,
    reason:linkConflict?'O IP cadastrado difere do destino registrado para esta porta.':macConflict?'O MAC cadastrado difere do MAC observado nesse IP.':ipConflict?'Esse MAC foi observado em outro IP; pode haver DHCP ou cadastro antigo.':ambiguous?'Há mais de um MAC associado a esse IP no levantamento.':''};
}
export function portDisplay(port = {}, sw = {}, number, inventory, duplicates = {ips:new Map(),macs:new Map()}) {
  const identified=identifyPort(port,sw,number,inventory);
  const repeatedIP=(duplicates.ips.get(normalizeIP(port.ipAddress)) || []).length>1;
  const repeatedMAC=(duplicates.macs.get(normalizeMAC(port.macAddress)) || []).length>1;
  const registered=isRegistered(port), damaged=port.status==='damaged';
  return { ...identified,registered,damaged,repeatedIP,repeatedMAC,
    warning:identified.conflict || repeatedIP || repeatedMAC || /divergente/i.test(identified.link?.evidence || ''),
    name:port.deviceName || (!identified.conflict && identified.identity?.name) || (registered?'Dispositivo sem nome':'Sem cadastro'),
    type:port.deviceType !== 'vazio' && TYPE_LABELS[port.deviceType] ? port.deviceType : (!identified.conflict && identified.identity?.type) || (registered?'outro':'vazio'),
    state:damaged?'Danificada':registered?'Cadastrada':identified.identity?'Identificação sugerida':'Sem cadastro'};
}
export function searchMatches(value, term) {
  const fold=x=>String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const hay=fold(value),needle=fold(term).trim();
  return !needle || hay.includes(needle) || (/^[a-f0-9:\-.]{5,}$/i.test(needle) && normalizeMAC(value).includes(normalizeMAC(needle)));
}
export function filterPort(display, filter) {
  return filter==='all' || filter==='registered'&&display.registered || filter==='unknown'&&!display.registered ||
    filter==='warnings'&&display.warning || filter==='damaged'&&display.damaged || filter===display.type;
}
export function summarize(data,inventory) {
  const result={switches:Object.keys(data).length,ports:0,registered:0,unknown:0,warnings:0,damaged:0};
  const duplicates=duplicateIndex(data);
  for(const sw of Object.values(data)) {
    let number=0;
    for(const block of sw.layout || []) for(let i=0;i<Math.min(256,Number(block.count)||0);i++) {
      const d=portDisplay(sw.ports?.[++number] || {},sw,number,inventory,duplicates);
      result.ports++;if(d.registered)result.registered++;else result.unknown++;
      if(d.warning)result.warnings++;if(d.damaged)result.damaged++;
    }
  }
  return result;
}
export function createSwitchElement(sw, inventory, duplicates) {
  const e=escapeHTML, article=document.createElement('article');
  article.className='switch-device';article.dataset.switchId=sw.id;
  const url=safeURL(sw.url),productURL=safeURL(sw.productUrl);
  article.innerHTML=`<header class="switch-header"><div class="switch-info"><span class="eyebrow">${e(sw.location || 'Localização não cadastrada')}</span><h2 class="switch-name">${e(sw.name || 'Switch sem nome')}</h2><div class="switch-model">${e(sw.modelNumber || sw.model || 'Modelo não cadastrado')}</div></div>
    <div class="switch-metadata"><span>IP <strong>${e(sw.ip || 'Não informado')}</strong></span><span>MAC ${e(sw.mac || 'Não informado')}</span><span>Patrimônio ${e(sw.assetId || 'Não informado')}</span><div>${url?`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">Gerenciar</a>`:''} ${productURL?`<a href="${e(productURL)}" target="_blank" rel="noopener noreferrer">Produto</a>`:''}</div></div>
    <div class="switch-actions"><button type="button" class="edit-switch-btn" aria-label="Editar switch ${e(sw.name)}">Editar</button><button type="button" class="delete-switch-btn" aria-label="Apagar switch ${e(sw.name)}">Excluir</button></div></header>`;
  const ports=document.createElement('div');ports.className='switch-ports';
  const rows=[];let number=1;
  for(const block of sw.layout || []) {
    const count=Math.max(0,Math.min(256,Number(block.count)||0));
    for(let offset=0;offset<count;offset+=12) {
      const size=Math.min(12,count-offset),start=number,end=number+size-1;
      const group=document.createElement('section');group.className='port-group';
      const label=document.createElement('h3');label.className='port-group-label';label.textContent=`${block.type==='sfp'?'Fibra / SFP':'RJ45'} · ${start}–${end}`;
      group.append(label);const grid=document.createElement('div');grid.className='port-block';grid.style.setProperty('--columns',String(Math.ceil(size/2)));grid.setAttribute('aria-label',label.textContent);
      const buttons=[];
      for(let i=0;i<size;i++) {
        const portId=number++,port=sw.ports?.[portId] || {},d=portDisplay(port,sw,portId,inventory,duplicates);
        const button=document.createElement('button');button.type='button';
        button.className=`port port-${block.type==='sfp'?'sfp':'copper'} ${d.damaged?'status-damaged':d.registered?`status-active port-type-${d.type}`:d.identity?'status-suggested':'status-unknown'}${d.warning?' has-warning':''}`;
        button.dataset.portId=String(portId);
        button.setAttribute('aria-label',`Porta ${portId}: ${d.name}; ${d.state}; ${port.ipAddress || 'IP não informado'}${d.warning?'; cadastro a conferir':''}`);
        button.title=button.getAttribute('aria-label');
        button.innerHTML=`<span class="port-top"><span class="port-number">${portId}</span>${d.warning?'<span class="port-warning" aria-hidden="true">!</span>':''}</span><span class="port-device">${e(d.name)}</span><span class="port-kind">${e(d.damaged?'Danificada':d.registered?TYPE_LABELS[d.type]:d.identity?'Sugestão':'Sem cadastro')}</span>`;
        buttons.push(button);
        if(d.registered || d.identity || d.damaged) rows.push({portId,port,d});
      }
      buttons.filter((_,i)=>i%2===0).concat(buttons.filter((_,i)=>i%2===1)).forEach(b=>grid.append(b));
      group.append(grid);ports.append(group);
    }
  }
  article.append(ports);
  const details=document.createElement('details');details.className='port-table';
  details.open=rows.length>0;
  details.innerHTML=`<summary>${rows.length} portas com cadastro, sugestão ou dano · ver dispositivos</summary><div class="table-scroll"><table><thead><tr><th>Porta</th><th>Dispositivo</th><th>IP / MAC</th><th>VLAN</th><th>Registro</th></tr></thead><tbody>${rows.map(({portId,port,d})=>`<tr data-port-id="${portId}"><td><button type="button" class="table-port-btn" data-port-id="${portId}" aria-label="Abrir porta ${portId}">${portId}</button></td><td><strong>${e(d.name)}</strong><span>${e(port.deviceModel || d.identity?.model || TYPE_LABELS[d.type])}</span></td><td>${e(port.ipAddress || d.identity?.ip || 'Não informado')}<span>${e(port.macAddress || 'MAC não informado')}</span></td><td>${e(port.vlanId || '—')}</td><td><span class="record-tag ${d.warning?'record-warning':''}">${e(d.warning?'Conferir cadastro':d.state)}</span>${d.identity?'<span>Identidade cruzada com levantamento</span>':''}</td></tr>`).join('')}</tbody></table></div>`;
  article.append(details);return article;
}
