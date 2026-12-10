// FlootyApp JavaScript - WebSocket-based bidirectional communication

const state = {
    connected: false,
    currentSession: null,
    currentSessionInfo: null,
    sessions: [],
    messages: [],
    isStreaming: false,
    streamingContent: '',
    waitingForTool: false,
    availableModels: [],
    currentModel: '',
    currentProvider: 'ollama',
    rightPanelTab: 'activity',
    workspacePath: '.',
    workspaceFiles: [],
    activities: [],
    themeSettings: {},
    modelDropdownOpen: false
};

let ws = null;
let wsReconnectAttempts = 0;
const MAX_WS_RECONNECT = 5;

function connectWebSocket() {
    const wsUrl = CONFIG.WS_URL || 'ws://localhost:8081';
    console.log('[WS] Connecting to', wsUrl);
    
    try {
        ws = new WebSocket(wsUrl);
        
        ws.onopen = () => {
            console.log('[WS] Connected');
            wsReconnectAttempts = 0;
            state.connected = true;
            updateConnectionUI();
            
            ws.send(JSON.stringify({
                type: 'identify',
                client_type: 'flootyapp',
                timestamp: new Date().toISOString().replace("Z", "")
            }));
        };
        
        ws.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                console.log('[WS] Received:', msg.type);
                handleServerMessage(msg);
            } catch (e) {
                console.error('[WS] Parse error:', e);
            }
        };
        
        ws.onclose = () => {
            console.log('[WS] Disconnected');
            state.connected = false;
            updateConnectionUI();
            if (wsReconnectAttempts < MAX_WS_RECONNECT) {
                wsReconnectAttempts++;
                setTimeout(connectWebSocket, 2000);
            }
        };
        
        ws.onerror = (err) => console.error('[WS] Error:', err);
        
    } catch (e) {
        console.error('[WS] Failed to connect:', e);
    }
}

function handleServerMessage(msg) {
    console.log('[WS] Handling message:', msg.type, msg);
    switch (msg.type) {
        case 'welcome':
            ws.send(JSON.stringify({type: 'list_sessions', timestamp: new Date().toISOString().replace("Z", "")}));
            break;
        case 'sessions_list':
            state.sessions = msg.sessions || [];
            renderSessions();
            break;
        case 'session_created':
            state.sessions.push({id: msg.session_id, name: msg.name, provider: msg.provider, model: msg.model});
            state.currentSession = msg.session_id;
            state.messages = [];
            renderSessions();
            break;
        case 'messages_list':
            state.messages = msg.messages || [];
            renderMessages();
            break;
        case 'stream_chunk':
            state.isStreaming = true;
            state.streamingContent += msg.chunk || '';
            updateStreamingUI();
            break;
        case 'stream_complete':
            state.isStreaming = false;
            if (state.streamingContent) {
                addMessage({role: 'assistant', content: state.streamingContent});
                state.streamingContent = '';
            }
            updateStatus('Ready');
            renderMessages();
            break;
        case 'tool_call':
            showToolModal(msg.tool_call);
            break;
        case 'models_list':
            state.availableModels = msg.models || [];
            break;
        case 'error':
            console.error('[WS] Server error:', msg.error || msg);
            updateStatus('Error: ' + (msg.error || 'Unknown error'));
            break;
    }
    updateConnectionUI();
}

function sendToServer(type, data = {}) {
    const payload = JSON.stringify({type, ...data, timestamp: new Date().toISOString().replace("Z", "")});
    console.log('[WS→]', type);
    if (ws?.readyState === WebSocket.OPEN) {
        ws.send(payload);
    }
}

function updateConnectionUI() {
    const badge = document.getElementById('connectionStatus');
    if (badge) {
        badge.textContent = state.connected ? 'Connected' : 'Disconnected';
        badge.className = 'status-badge ' + (state.connected ? 'connected' : 'disconnected');
    }
}

function updateStatus(text) {
    const el = document.getElementById('statusText');
    if (el) el.textContent = text;
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Actions
function sendMessage() {
    const text = document.getElementById('userInput')?.value.trim();
    if (!text || state.isStreaming) return;
    addMessage({role: 'user', content: text});
    document.getElementById('userInput').value = '';
    sendToServer('send_message', {content: text, session_id: state.currentSession});
    updateStatus('Sending...');
}

function newSession() {
    sendToServer('create_session', {
        name: 'New Session',
        provider: state.currentProvider || 'ollama',
        model: state.currentModel || ''
    });
}

function switchSession(id) {
    state.currentSession = id;
    sendToServer('switch_session', {session_id: id});
    renderSessions();
}

function closeSession(id) {
    event.stopPropagation();
    if (confirm('Close this session?')) {
        sendToServer('close_session', {session_id: id});
    }
}

function requestModels() {
    sendToServer('list_models', {provider: state.currentProvider});
}

function setModel(modelName) {
    state.currentModel = modelName;
    sendToServer('set_model', {model: modelName});
}

function confirmTool(approved) {
    sendToServer('tool_response', {approved});
    hideToolModal();
}

// Rendering
function renderSessions() {
    const el = document.getElementById('sessionsList');
    if (!el) return;
    el.innerHTML = state.sessions.map(s => `
        <div class="session-card ${s.id === state.currentSession ? 'active' : ''}" onclick="switchSession('${s.id}')">
            <div class="session-name">${escapeHtml(s.name)}</div>
            <button onclick="event.stopPropagation(); closeSession('${s.id}')">×</button>
        </div>
    `).join('');
}

function renderMessages() {
    const el = document.getElementById('chatArea');
    if (!el) return;
    if (state.messages.length === 0) {
        el.innerHTML = '<div class="welcome"><h2>Welcome to Flooty</h2><p>Create a session to start.</p></div>';
        return;
    }
    el.innerHTML = state.messages.map(m => `
        <div class="message ${m.role}">
            <div class="message-header">${m.role === 'user' ? '👤 You' : '🤖 Assistant'}</div>
            <div class="message-content">${escapeHtml(m.content || '')}</div>
        </div>
    `).join('');
    el.scrollTop = el.scrollHeight;
}

function addMessage(msg) {
    state.messages.push(msg);
    renderMessages();
}

function updateStreamingUI() {
    const el = document.getElementById('chatArea');
    if (!el) return;
    let div = el.querySelector('.streaming');
    if (!div) {
        div = document.createElement('div');
        div.className = 'message assistant streaming';
        div.innerHTML = '<div class="message-header">🤖 Assistant</div><div class="message-content"></div>';
        el.appendChild(div);
    }
    div.querySelector('.message-content').innerHTML = escapeHtml(state.streamingContent);
    el.scrollTop = el.scrollHeight;
}

function showToolModal(tool) {
    state.waitingForTool = true;
    state.currentTool = tool;
    const content = document.getElementById('toolContent');
    if (content) {
        content.innerHTML = `<strong>${escapeHtml(tool.tool_name)}</strong><pre>${escapeHtml(JSON.stringify(tool.arguments, null, 2))}</pre>`;
    }
    document.getElementById('toolModal')?.classList.remove('hidden');
}

function hideToolModal() {
    state.waitingForTool = false;
    document.getElementById('toolModal')?.classList.add('hidden');
}

function toggleModelDropdown() {
    state.modelDropdownOpen = !state.modelDropdownOpen;
    document.getElementById('modelDropdown')?.classList.toggle('open', state.modelDropdownOpen);
    if (state.modelDropdownOpen) requestModels();
}

function renderModelDropdown(filter = '') {
    const el = document.getElementById('modelDropdown');
    if (!el) return;
    const models = state.availableModels.filter(m => m.name.toLowerCase().includes(filter.toLowerCase()));
    el.innerHTML = models.map(m => `
        <div class="model-option" onclick="setModel('${m.name}'); toggleModelDropdown();">${escapeHtml(m.name)}</div>
    `).join('');
}

// Input handling
function handleKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
}

function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 150) + 'px';
}

// Init
document.addEventListener('DOMContentLoaded', connectWebSocket);
console.log('FlootyApp initialized');
