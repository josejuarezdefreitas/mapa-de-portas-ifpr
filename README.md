# 🗺️ Mapa de Portas de Switch - IFPR

Este projeto é uma aplicação web para mapeamento e gerenciamento de portas de switches de rede, desenvolvido para o IFPR - Campus União da Vitória.

## ✨ Funcionalidades

* Visualização gráfica de múltiplos switches e suas portas.
* Autenticação de utilizadores com Firebase.
* Adição, edição e exclusão de switches e dados de portas (IP, MAC, VLAN, etc.).
* Sistema de busca em tempo real.
* Cores de porta dinâmicas baseadas no tipo de dispositivo conectado.
* Histórico de alterações (logs) para auditoria.
* Gerenciador de modelos de switch, permitindo adicionar novos equipamentos sem alterar o código.
* Interface responsiva e intuitiva com notificações de feedback.

## 🚀 Tecnologias Utilizadas

* HTML5
* CSS3
* JavaScript (ES6 Modules)
* Firebase (Authentication e Realtime Database)

## 🔧 Como Executar Localmente

1.  Clone este repositório.
2.  Como o projeto usa Módulos ES6, ele precisa ser servido por um servidor web local para funcionar.
3.  Se tiver Python instalado, navegue até a pasta do projeto e execute:
    ```bash
    python -m http.server
    ```
4.  Acesse `http://localhost:8000` no seu navegador.
## Leitura automática privada no painel publicado

O botão **Conectar coletor** conecta este painel ao coletor em execução no mesmo computador Windows. Na janela local, escolha **Permitir leitura nesta sessão** e mantenha essa janela aberta. A coleta aparece no resumo, nos cartões de portas, na busca por IP/MAC/nome e na tabela de leituras por switch.

O GitHub Pages hospeda somente o código. Ele não acessa SNMP e não contém telemetria, inventário privado, credenciais ou comunidades. Os dados passam do coletor local para a sessão do painel com `postMessage`, validando origem exata, janela e identificador aleatório de sessão. Não são gravados no GitHub, no Firebase nem no armazenamento local. O cadastro manual continua independente.

Requisitos: coletor atualizado com `bridge.html`, `bridge.js`, `live-model.js` e `live-client.js`, serviço em `http://127.0.0.1:8795`, computador ligado e autenticação normal do painel. Em outro computador sem coletor, os cadastros continuam acessíveis e a leitura automática fica desconectada. A cópia local do mapa consulta sua própria API, sem janela adicional.

Uma leitura expira após 90 segundos. Link conectado e MAC aprendido indicam alcance pela porta, inclusive através de outro switch, AP ou telefone. Os nomes dependem das referências disponíveis; o sistema não garante identificar todo dispositivo.

Nunca adicionar ao repositório: `config.json`, `identities.json`, pasta `data/`, arquivos DPAPI, exportações ARP/LLDP ou snapshots de coleta.
