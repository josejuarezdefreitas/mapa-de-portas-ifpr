import { createSwitchElement as buildSwitchElement, buildInventory, duplicateIndex, identifyPort, portDisplay, summarize, searchMatches, filterPort, escapeHTML, normalizeIP, normalizeMAC } from './port-map.js';
import {attachLiveMap,paintLiveMap,liveSearchText} from './live-client.js?v=20261127-2';
// main.js

// Importações do Firebase
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/9.15.0/firebase-auth.js";
import { auth, database } from './firebase-config.js';
import { ref, onValue, set, update, remove, push, serverTimestamp, query, orderByChild, limitToLast, get, startAt, endAt } from "https://www.gstatic.com/firebasejs/9.15.0/firebase-database.js";

// Referências principais do Firebase
const dbRef = ref(database, 'switches');
const templatesRef = ref(database, 'switchTemplates');

// Verifica se o utilizador está autenticado
let started = false;
onAuthStateChanged(auth, user => {
    if (user) {
        console.log("Utilizador autenticado:", user.email);
        if (!started) { started = true; startApp(); }
    } else {
        if (!window.location.pathname.endsWith('login.html')) {
            window.location.href = 'login.html';
        }
    }
});

// Função principal que inicializa a aplicação
function startApp() {
    
    // --- 1. SELEÇÃO DE ELEMENTOS DO DOM ---
    const switchRack = document.querySelector('.switch-rack');
    const searchBar = document.getElementById('search-bar');
    const addSwitchBtn = document.getElementById('add-switch-btn');
    const portTooltip = document.getElementById('port-tooltip');
    const logsBtn = document.getElementById('logs-btn');
    const templatesBtn = document.getElementById('templates-btn');
	const logoutBtn = document.getElementById('logout-btn');
    
    // Modais e seus componentes
    const portModal = document.getElementById('port-modal');
    const portForm = document.getElementById('port-form');
    const addSwitchModal = document.getElementById('add-switch-modal');
    const addSwitchForm = document.getElementById('add-switch-form');
    const switchTemplateSelect = document.getElementById('switch-template');
    const editSwitchModal = document.getElementById('edit-switch-modal');
    const editSwitchForm = document.getElementById('edit-switch-form');
    const deleteConfirmModal = document.getElementById('delete-confirm-modal');
    const deleteConfirmForm = document.getElementById('delete-confirm-form');
    const deleteSwitchNameSpan = document.getElementById('delete-switch-name');
    const deleteConfirmInput = document.getElementById('delete-confirm-input');
    const deleteConfirmBtn = document.getElementById('delete-confirm-btn');
    const logsModal = document.getElementById('logs-modal');
    const logsContainer = document.getElementById('logs-container');
    const templatesModal = document.getElementById('templates-modal');
    const templatesList = document.getElementById('templates-list');
    const templateForm = document.getElementById('template-form');
    const templateFormTitle = document.getElementById('template-form-title');
    const saveTemplateBtn = document.getElementById('save-template-btn');
    const cancelEditTemplateBtn = document.getElementById('cancel-edit-template-btn');
	
	// --- Adicione este bloco para a funcionalidade de pesquisa ---
    searchBar.addEventListener('input', applyFilters);
    document.getElementById('port-filter').addEventListener('change', applyFilters);
    // --- 2. VARIÁVEIS DE ESTADO DA APLICAÇÃO ---
    let appData = {};
    let templateData = {};
    let inventory = { entries: [], links: [], date: '' };
    const inventoryStorageKey = 'ifpr-port-inventory-v1-' + auth.currentUser.uid;
    try { const saved = localStorage.getItem(inventoryStorageKey); if (saved) inventory = buildInventory(JSON.parse(saved)); } catch { /* Optional local inventory must not prevent login. */ }
    let duplicates = duplicateIndex({});
    let currentEditing = { switchId: null, portId: null, type: null };
    let switchToDeleteId = null;
    attachLiveMap(()=>appData,applyFilters);
	
    // Objeto local para a migração inicial dos modelos
    const initialSwitchTemplates = {
        "Aruba-1930-48G": { name: "Aruba 1930 48G", model: "52 Portas (48 Cobre + 4 Fibra)", layout: [{ type: 'copper', count: 48 }, { type: 'sfp', count: 4 }] },
        "ECS2100-28T": { name: "Edge-Core ECS2100-28T", model: "28 Portas (24 Cobre + 4 Fibra)", layout: [{ type: 'copper', count: 24 }, { type: 'sfp', count: 4 }] },
        "Cisco-24": { name: "Cisco-24 Portas", model: "24 Portas Cobre", layout: [{ type: 'copper', count: 24 }, { type: 'sfp', count: 4 }] },
		"Edge-Core-24": { name: "Edge-Core 24 Portas", model: "24 Portas Cobre", layout: [{ type: 'copper', count: 24 }, { type: 'sfp', count: 4 }] }
    };

    // --- 3. FUNÇÕES AUXILIARES E DE RENDERIZAÇÃO ---
    let lastModalTrigger = null;
    function openModal(modalElement) {
        if (!modalElement) return;
        lastModalTrigger = document.activeElement;
        modalElement.style.display = 'flex';
        const content = modalElement.querySelector('.modal-content');
        content.setAttribute('role', 'dialog'); content.setAttribute('aria-modal','true');
        const title=content.querySelector('h2'); if(title) content.setAttribute('aria-label',title.textContent);
        content.querySelector('input:not([type=hidden]),select,textarea,button')?.focus();
        portTooltip.style.display='none';
    }
    function closeModal(modalElement) { if (modalElement) { modalElement.style.display = 'none'; if(lastModalTrigger?.isConnected) lastModalTrigger.focus(); } }
    document.addEventListener('keydown', event => {
        const modal=[...document.querySelectorAll('.modal-overlay')].find(m=>m.style.display==='flex');
        if(!modal) return;
        if(event.key==='Escape') closeModal(modal);
        if(event.key==='Tab') {
            const items=[...modal.querySelectorAll('button,input:not([type=hidden]),select,textarea,a[href]')].filter(x=>!x.disabled && x.getClientRects().length);
            if(!items.length) return;
            const first=items[0],last=items[items.length-1];
            if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
            else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
        }
    });

    function downloadJSON(filename, data) {
        const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    document.getElementById('export-map-btn').addEventListener('click',()=>downloadJSON('backup-mapa-portas-'+new Date().toISOString().slice(0,10)+'.json',{exportedAt:new Date().toISOString(),switches:appData,templates:templateData}));
    document.getElementById('identify-btn').addEventListener('click',()=>document.getElementById('inventory-file').click());
    document.getElementById('clear-inventory-btn').addEventListener('click',()=>{
        inventory={entries:[],links:[],date:''};try{localStorage.removeItem(inventoryStorageKey);}catch{}
        renderAllSwitches();showToast('Levantamento removido deste navegador. Os cadastros foram preservados.');
    });
    document.getElementById('inventory-file').addEventListener('change',async event=>{
        const file=event.target.files?.[0];if(!file)return;
        try{
            if(file.size>5*1024*1024)throw new Error('O arquivo deve ter no máximo 5 MB.');
            const raw=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
            const parsed=buildInventory(raw);inventory=parsed;
            let persisted=true;try{localStorage.setItem(inventoryStorageKey,JSON.stringify(raw));}catch{persisted=false;}
            renderAllSwitches();showToast(parsed.entries.length+' registros carregados'+(persisted?' neste navegador.':' apenas nesta sessão; o navegador não permitiu salvar localmente.'));
        }catch(error){showToast(error.message || 'Não foi possível abrir o inventário.','error');}
        event.target.value='';
    });

    function applyFilters() {
        const term=searchBar.value.trim(),filter=document.getElementById('port-filter').value;
        let visible=0,matches=0;
        document.querySelectorAll('.switch-device').forEach(element=>{
            const sw=appData[element.dataset.switchId];if(!sw)return;
            const switchMatch=searchMatches([sw.name,sw.location,sw.ip,sw.mac,sw.model,sw.modelNumber,sw.assetId].join(' '),term);
            let count=0;
            element.querySelectorAll('.port').forEach(button=>{
                const id=button.dataset.portId,p=sw.ports?.[id] || {},d=portDisplay(p,sw,id,inventory,duplicates);
                const text=[id,p.deviceName,p.deviceType,p.deviceModel,p.ipAddress,p.macAddress,p.notes,'VLAN '+(p.vlanId || ''),d.name,d.identity?.model,liveSearchText(sw.ip,id)].join(' ');
                const matched=(switchMatch || searchMatches(text,term)) && filterPort(d,filter);
                button.classList.toggle('is-dimmed',!matched);
                button.classList.toggle('highlight',Boolean(term && matched));
                const row=element.querySelector('tbody tr[data-port-id="'+id+'"]');if(row)row.hidden=!matched;
                if(matched){count++;matches++;}
            });
            element.hidden=!count;if(count)visible++;
        });
        document.getElementById('filter-result').textContent=visible+' switches · '+matches+' portas no filtro';
        document.getElementById('empty-result').hidden=visible>0;
    }
    function renderInventoryState() {
        const loaded=inventory.entries.length>0;
        document.getElementById('inventory-state').textContent=loaded?inventory.entries.length+' registros de identificação · levantamento de '+(inventory.date || 'data não informada'):'Carregue o levantamento para cruzar IPs e MACs com os cadastros.';
        document.getElementById('clear-inventory-btn').hidden=!loaded;
        const byIP=new Map();
        for(const row of inventory.entries)if(row.ip && !byIP.has(row.ip))byIP.set(row.ip,row);
        const rows=[...byIP.values()].sort((a,b)=>a.ip.localeCompare(b.ip,undefined,{numeric:true}));
        document.getElementById('inventory-ips').innerHTML=rows.map(r=>'<option value="'+escapeHTML(r.ip)+'">'+escapeHTML(r.name)+'</option>').join('');
        document.getElementById('inventory-catalog').hidden=!loaded;
        document.getElementById('inventory-catalog-table').innerHTML='<table><thead><tr><th>IP observado</th><th>Identificação / modelo</th><th>MAC</th><th>Portas do cadastro</th></tr></thead><tbody>'+rows.map(r=>{
            const ports=[];
            for(const sw of Object.values(appData))for(const [id,port] of Object.entries(sw.ports || {})){
                if(normalizeIP(port.ipAddress)===r.ip || (r.mac && normalizeMAC(port.macAddress)===r.mac))ports.push((sw.name || 'Switch')+' · porta '+id);
            }
            return '<tr><td>'+escapeHTML(r.ip)+'</td><td><strong>'+escapeHTML(r.name || 'Identificação pendente')+'</strong><span>'+escapeHTML(r.model || '')+'</span></td><td>'+escapeHTML(r.mac?r.mac.match(/.{2}/g).join(':'):'Não informado')+'</td><td>'+escapeHTML(ports.length?ports.join('; '):'Porta física pendente')+'</td></tr>';
        }).join('')+'</tbody></table>';
    }
    for(const input of [document.getElementById('ip-address'),document.getElementById('mac-address')])input.addEventListener('input',()=>{
        if(currentEditing.type!=='port')return;
        currentEditing.pendingIdentification=null;
        showIdentification(appData[currentEditing.switchId] || {},currentEditing.portId,Object.fromEntries(new FormData(portForm).entries()));
    });
    function showIdentification(sw, number, port) {
        const result=portDisplay(port,sw,number,inventory,duplicates),panel=document.getElementById('port-identification');
        panel.replaceChildren();
        const add=text=>{const p=document.createElement('p');p.textContent=text;panel.append(p);};
        if(result.repeatedIP)add('Conferir: este IP está cadastrado em mais de uma porta. Isso não comprova conflito na rede.');
        if(result.repeatedMAC)add('Conferir: este MAC aparece em mais de uma porta do cadastro.');
        if(result.conflict)add(result.reason+' Nenhum campo será substituído automaticamente.');
        if(result.identity){add('Levantamento: '+result.identity.name);add(result.identity.evidence);add('Fonte: '+result.identity.source);}
        if(result.link)add('Ligação cadastrada: '+result.link.note);
        if(!result.identity && !result.link)add('Identidade não cruzada. A descoberta por IP não identifica sozinha a porta física do switch.');
        if(Object.keys(result.suggestions).length && !result.conflict){
            const button=document.createElement('button');button.type='button';button.textContent='Preencher campos vazios com a identificação';
            button.addEventListener('click',()=>{
                for(const [key,value] of Object.entries(result.suggestions)){
                    const input=portForm.elements[key];if(input && (!input.value || input.value==='vazio'))input.value=value;
                }
                currentEditing.pendingIdentification={source:result.identity.source,observedAt:inventory.date,method:'IP/MAC ou ligação cadastrada; revisado no formulário'};
                button.disabled=true;button.textContent='Campos preenchidos — revise antes de salvar';
            });panel.append(button);
        }
    }

    function showToast(message, type = 'success') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => toast.remove(), 4000);
    }

    function createLogEntry(action, switchId, portId, details = '') {
        const user = auth.currentUser;
        if (!user) return; 
        const logRef = ref(database, 'logs');
        const switchName = appData[switchId]?.name || 'N/A';
        const newLog = { userEmail: user.email, timestamp: serverTimestamp(), action, switchId, switchName, portId, details };
        push(logRef, newLog);
    }

    function renderAllSwitches() {
        if (!switchRack) return;
        switchRack.innerHTML = '';
        duplicates = duplicateIndex(appData);
        const sortedIds = Object.keys(appData).sort((a, b) => (appData[a]?.name || '').localeCompare(appData[b]?.name || ''));
        sortedIds.forEach(id => {
            const switchObj = appData[id];
            if (switchObj) {
                const switchElement = createSwitchElement({ ...switchObj, id });
                switchRack.appendChild(switchElement);
            }
        });
        attachEventListeners();
        const stats=summarize(appData,inventory);
        document.getElementById('network-summary').innerHTML = [['Switches',stats.switches],['Portas',stats.ports],['Cadastradas',stats.registered],['Sem cadastro',stats.unknown],['A conferir',stats.warnings]].map(([label,value])=>'<div class="summary-item"><strong>'+value+'</strong><span>'+label+'</span></div>').join('');
        renderInventoryState();
        paintLiveMap();
        applyFilters();
    }

    function createSwitchElement(switchObj) { return buildSwitchElement(switchObj,inventory,duplicates); }

    function populateSwitchTemplateOptions() {
        if (!switchTemplateSelect) return;
        switchTemplateSelect.innerHTML = '';
        Object.entries(templateData).forEach(([key, template]) => {
            const option = document.createElement('option');
            option.value = key;
            option.textContent = template.name;
            switchTemplateSelect.appendChild(option);
        });
    }
    
    function renderTemplatesList() {
        if (!templatesList) return;
        templatesList.innerHTML = '';
        Object.entries(templateData).forEach(([id, template]) => {
            const item = document.createElement('div');
            item.className = 'template-item';
            item.innerHTML = `
                <span>${escapeHTML(template.name)}</span>
                <div class="template-item-actions">
                    <button class="edit-template-btn" data-id="${id}" title="Editar">✏️</button>
                    <button class="delete-template-btn" data-id="${id}" title="Apagar">🗑️</button>
                </div>`;
            templatesList.appendChild(item);
        });
    }

    function resetTemplateForm() {
        templateForm.reset();
        templateForm.elements.templateId.value = '';
        templateFormTitle.textContent = 'Adicionar Novo Modelo';
        saveTemplateBtn.textContent = 'Adicionar Modelo';
        cancelEditTemplateBtn.style.display = 'none';
    }

    // --- 4. LISTENERS DE DADOS DO FIREBASE ---
    async function listenForTemplates() {
        const snapshot = await get(templatesRef);
        if (!snapshot.exists()) {
            await set(templatesRef, initialSwitchTemplates);
        }
        onValue(templatesRef, (snapshot) => {
            templateData = snapshot.val() || {};
            populateSwitchTemplateOptions(); 
            renderTemplatesList();
        });
    }

    function listenForData() {
        onValue(dbRef, (snapshot) => {
            appData = snapshot.val() || {};
            document.getElementById('connection-state').textContent='Cadastros sincronizados';
            renderAllSwitches();
        },error=>{document.getElementById('connection-state').textContent='Não foi possível carregar os cadastros';showToast('Falha de acesso ao Firebase. Verifique sua sessão.','error');});
    }

    // --- 5. LISTENERS DE EVENTOS DE INTERAÇÃO DO UTILIZADOR ---
    function attachEventListeners() {
        document.querySelectorAll('.port, .table-port-btn').forEach(port => {
            port.addEventListener('click', (e) => {
                const switchId = e.currentTarget.closest('.switch-device').dataset.switchId;
                const portId = e.currentTarget.dataset.portId;
                currentEditing = { type: 'port', switchId, portId };
                const portData = appData[switchId]?.ports?.[portId] || {};
                document.getElementById('port-modal-title').textContent = `Editando: ${appData[switchId]?.name} - Porta ${portId}`;
                portForm.reset();
                Object.keys(portData).forEach(key => {
                    if (portForm.elements[key]) portForm.elements[key].value = portData[key];
                });
                showIdentification(appData[switchId],portId,portData);
                openModal(portModal);
            });
            port.addEventListener('mouseover', (e) => {
                const switchId = e.currentTarget.closest('.switch-device').dataset.switchId;
                const portId = e.currentTarget.dataset.portId;
                const portData = appData[switchId]?.ports?.[portId];
                if (portData && portData.status !== 'damaged' && portData.deviceType !== 'vazio') {
                    portTooltip.textContent = [portData.deviceName || 'Dispositivo sem nome','Tipo: '+(portData.deviceType || 'Não informado'),'IP: '+(portData.ipAddress || 'Não informado'),'MAC: '+(portData.macAddress || 'Não informado'),'VLAN: '+(portData.vlanId || 'Não informada')].join('\n');
                    portTooltip.style.display = 'block';
                }
            });
            port.addEventListener('mousemove', (e) => {
                portTooltip.style.left = Math.max(8,Math.min(e.clientX+15,window.innerWidth-portTooltip.offsetWidth-8))+'px';
                portTooltip.style.top = Math.max(8,Math.min(e.clientY+15,window.innerHeight-portTooltip.offsetHeight-8))+'px';
            });
            port.addEventListener('mouseout', () => {
                portTooltip.style.display = 'none';
            });
        });

        document.querySelectorAll('.edit-switch-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const switchId = e.currentTarget.closest('.switch-device').dataset.switchId;
                currentEditing = { type: 'switch', switchId };
                const switchObj = appData[switchId];
                if (!switchObj) return;
                Object.keys(switchObj).forEach(key => {
                    if (editSwitchForm.elements[key]) editSwitchForm.elements[key].value = switchObj[key];
                });
                openModal(editSwitchModal);
            });
        });

        document.querySelectorAll('.delete-switch-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const switchId = e.currentTarget.closest('.switch-device').dataset.switchId;
                switchToDeleteId = switchId; 
                deleteSwitchNameSpan.textContent = appData[switchId]?.name;
                deleteConfirmInput.value = '';
                deleteConfirmBtn.disabled = true;
                openModal(deleteConfirmModal);
            });
        });
    }

    addSwitchBtn.addEventListener('click', () => openModal(addSwitchModal));
    // SUBSTITUA o seu listener de logsBtn.addEventListener('click', ...) inteiro por este:

logsBtn.addEventListener('click', () => {
    const logStartDateInput = document.getElementById('log-start-date');
    const logEndDateInput = document.getElementById('log-end-date');
    const logFilterBtn = document.getElementById('log-filter-btn');

    // Função interna para buscar e renderizar os logs
    const fetchAndRenderLogs = async (startTimestamp = null, endTimestamp = null) => {
        logsContainer.innerHTML = '<p>A carregar histórico...</p>';

        let logQuery;
        if (startTimestamp && endTimestamp) {
            // Se as datas foram fornecidas, cria uma query com intervalo
            logQuery = query(ref(database, 'logs'), orderByChild('timestamp'), startAt(startTimestamp), endAt(endTimestamp));
        } else {
            // Caso contrário, busca os últimos 100 registros como antes
            logQuery = query(ref(database, 'logs'), orderByChild('timestamp'), limitToLast(100));
        }

        try {
            const snapshot = await get(logQuery);
            if (snapshot.exists()) {
                const logsData = snapshot.val();
                const sortedLogs = Object.values(logsData).reverse();

                logsContainer.innerHTML = sortedLogs.map(log => `
                    <div class="log-entry">
                        <div><span class="user">${escapeHTML(log.userEmail)}</span> alterou a porta <strong>${escapeHTML(log.portId)}</strong> do switch <strong>${escapeHTML(log.switchName)}</strong></div>
                        <div class="details">${escapeHTML(log.details)}</div>
                        <div class="time">${new Date(log.timestamp).toLocaleString('pt-BR')}</div>
                    </div>`).join('');
            } else {
                logsContainer.innerHTML = '<p>Nenhum registro de histórico encontrado para o período selecionado.</p>';
            }
        } catch (error) {
            console.error("Erro ao buscar logs:", error);
            logsContainer.innerHTML = '<p>Ocorreu um erro ao carregar o histórico.</p>';
        }
    };

    // Listener para o botão de filtrar
    logFilterBtn.onclick = () => {
        const startDate = logStartDateInput.value;
        const endDate = logEndDateInput.value;

        if (!startDate || !endDate) {
            alert('Por favor, selecione uma data de início e de fim.');
            return;
        }

        // Converte as datas para timestamp (milissegundos)
        // Adiciona a hora para garantir que o intervalo inclua o dia inteiro
        const startTimestamp = new Date(startDate + 'T00:00:00').getTime();
        const endTimestamp = new Date(endDate + 'T23:59:59').getTime();

        if(startTimestamp>endTimestamp){showToast('A data inicial deve vir antes da final.','error');return;}
        fetchAndRenderLogs(startTimestamp, endTimestamp);
    };

    // Ao abrir o modal, busca os logs mais recentes por padrão
    fetchAndRenderLogs();
    openModal(logsModal);
});
    templatesBtn.addEventListener('click', () => openModal(templatesModal));
    logoutBtn.addEventListener('click', () => {
        signOut(auth).then(() => {
            window.location.href = 'login.html';
        }).catch((error) => {
            console.error('Erro ao fazer logout:', error);
            showToast('Não foi possível sair. Tente novamente.', 'error');
        });
    });

    // Listeners de Formulários e Modais
    addSwitchForm.addEventListener('submit', e => {
        e.preventDefault();
        const templateKey = e.target.elements.templateKey.value;
        const customName = e.target.elements.customName.value;
        const template = templateData[templateKey];
        if (!template) { showToast('Modelo selecionado inválido.', 'error'); return; }
        const newSwitch = {
            id: `sw_${Date.now()}`, name: customName, model: template.model, layout: template.layout, 
            productUrl: template.productUrl || '', modelNumber: template.modelNumber || '',
            location: '', ip: '', assetId: '', mac: '', url: '', ports: {}
        };
        set(ref(database, `switches/${newSwitch.id}`), newSwitch).then(() => showToast(`Switch "${customName}" criado com sucesso!`));
        closeModal(addSwitchModal);
        e.target.reset();
    });

    editSwitchForm.addEventListener('submit', e => {
        e.preventDefault();
        if (currentEditing.type !== 'switch') return;
        const updatedData = Object.fromEntries(new FormData(e.target).entries());
        update(ref(database, `switches/${currentEditing.switchId}`), updatedData).then(() => showToast(`Switch "${updatedData.name}" atualizado!`));
        closeModal(editSwitchModal);
    });

    portForm.addEventListener('submit', e => {
        e.preventDefault();
        const { switchId, portId } = currentEditing;
        if (!switchId || !portId) return;
        const oldData = appData[switchId]?.ports?.[portId] || {};
        const newData = { ...oldData, ...Object.fromEntries(new FormData(portForm).entries()) };
        if(currentEditing.pendingIdentification) newData.identification=currentEditing.pendingIdentification;
        newData.status = 'active';
        let details = 'Dados da porta atualizados. ';
        Object.keys(newData).forEach(key => { if (newData[key] !== oldData[key]) details += `[${key}: "${oldData[key] || ''}" -> "${newData[key]}"] `; });
        const portRef = ref(database, `switches/${switchId}/ports/${portId}`);
        const saveButton=document.getElementById('save-data-btn');saveButton.disabled=true;
        set(portRef, newData).then(() => {
            showToast(`Porta ${portId} salva com sucesso!`);
            createLogEntry('update', switchId, portId, details.trim());
            closeModal(portModal);
        }).catch(error=>{ console.error('Falha ao salvar a porta:',error);showToast('Não foi possível salvar. Seus dados continuam no formulário.','error'); }).finally(()=>{saveButton.disabled=false;});
    });

    deleteConfirmForm.addEventListener('submit', e => {
        e.preventDefault();
        if (switchToDeleteId) {
            const switchName = appData[switchToDeleteId].name;
            remove(ref(database, `switches/${switchToDeleteId}`)).then(() => showToast(`Switch "${switchName}" apagado com sucesso.`, 'error'));
        }
        closeModal(deleteConfirmModal);
        switchToDeleteId = null;
    });

    deleteConfirmInput.addEventListener('input', () => {
        if (!switchToDeleteId) return;
        deleteConfirmBtn.disabled = deleteConfirmInput.value !== appData[switchToDeleteId].name;
    });
    
    document.getElementById('clear-data-btn').addEventListener('click', () => {
        const { switchId, portId } = currentEditing;
        if (!switchId || !portId) return;
        remove(ref(database, `switches/${switchId}/ports/${portId}`)).then(() => {
            showToast(`Dados da porta ${portId} foram limpos.`);
            createLogEntry('clear', switchId, portId, 'Todos os dados foram removidos.');
        });
        closeModal(portModal);
    });
    
    document.getElementById('mark-damaged-btn').addEventListener('click', () => {
        const { switchId, portId } = currentEditing;
        if (!switchId || !portId) return;
        update(ref(database, `switches/${switchId}/ports/${portId}`), { status: 'damaged' }).then(() => {
            showToast(`Porta ${portId} marcada como danificada.`, 'error');
            createLogEntry('damage', switchId, portId, 'Porta marcada como danificada.');
        });
        closeModal(portModal);
    });
    
    templateForm.addEventListener('submit', e => {
        e.preventDefault();
        const formData = new FormData(templateForm);
        const id = formData.get('templateId');
        const layout = [];
        if (formData.get('b1_count')) layout.push({ type: formData.get('b1_type'), count: Number(formData.get('b1_count')) });
        if (formData.get('b2_count')) layout.push({ type: formData.get('b2_type'), count: Number(formData.get('b2_count')) });
        const newTemplate = { name: formData.get('name'), model: formData.get('model'), modelNumber: formData.get('modelNumber'), productUrl: formData.get('productUrl'), layout };
        if (id) {
            update(ref(database, `switchTemplates/${id}`), newTemplate).then(() => showToast(`Modelo "${newTemplate.name}" atualizado!`));
        } else {
            push(ref(database, 'switchTemplates'), newTemplate).then(() => showToast(`Modelo "${newTemplate.name}" adicionado!`));
        }
        resetTemplateForm();
    });

    templatesList.addEventListener('click', e => {
        const target = e.target.closest('button');
        if (!target) return;
        const id = target.dataset.id;
        if (target.classList.contains('delete-template-btn')) {
            const templateName = templateData[id]?.name;
            if (confirm(`Tem a certeza que deseja apagar o modelo "${templateName}"?`)) {
                remove(ref(database, `switchTemplates/${id}`)).then(() => showToast(`Modelo "${templateName}" apagado.`, 'error'));
            }
        }
        if (target.classList.contains('edit-template-btn')) {
            const template = templateData[id];
            templateForm.elements.templateId.value = id;
            templateForm.elements.name.value = template.name;
            templateForm.elements.model.value = template.model;
            templateForm.elements.modelNumber.value = template.modelNumber || '';
            templateForm.elements.productUrl.value = template.productUrl || '';
            templateForm.elements.b1_count.value = '';
            templateForm.elements.b2_count.value = '';
            if (template.layout?.[0]) {
                templateForm.elements.b1_type.value = template.layout[0].type;
                templateForm.elements.b1_count.value = template.layout[0].count;
            }
            if (template.layout?.[1]) {
                templateForm.elements.b2_type.value = template.layout[1].type;
                templateForm.elements.b2_count.value = template.layout[1].count;
            }
            templateFormTitle.textContent = 'Editar Modelo';
            saveTemplateBtn.textContent = 'Salvar Alterações';
            cancelEditTemplateBtn.style.display = 'block';
        }
    });

    cancelEditTemplateBtn.addEventListener('click', resetTemplateForm);

    [portModal, addSwitchModal, editSwitchModal, deleteConfirmModal, logsModal, templatesModal].forEach(m => {
        if (m) {
            m.querySelector('.modal-close-btn').addEventListener('click', () => closeModal(m));
            m.addEventListener('click', e => { if (e.target === m) closeModal(m); });
        }
    });

    // --- 6. INICIALIZAÇÃO DA APLICAÇÃO ---
    listenForData();
    listenForTemplates();
}
