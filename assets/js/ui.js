/**
 * UI Rendering Functions
 * Updates DOM based on state
 */

const UI = {
    // Cache DOM elements
    elements: {},
    
    init() {
        this.elements = {
            connectionStatus: document.getElementById('connectionStatus'),
            tabContainer: document.getElementById('tabContainer'),
            chatArea: document.getElementById('chatArea'),
            userInput: document.getElementById('userInput'),
            statusText: document.getElementById('statusText'),
            activityList: document.getElementById('activityList'),
            workspaceList: document.getElementById('workspaceList'),
            workspacePath: document.getElementById('workspacePath'),
            toolModal: document.getElementById('toolModal'),
            toolContent: document.getElementById('toolContent'),
        };
        
        // Initial workspace load
        this.refreshWorkspace();
    },
    
    updateConnectionUI() {
        const el = this.elements.connectionStatus;
        if (!el) return;
        
        el.textContent = AppState.connected ? 'Connected' : 'Disconnected';
        el.className = 'status-badge ' + (AppState.connected ? 'connected' : 'disconnected');
    },
    
    updateStatus(text) {
        const el = this.elements.statusText;
        if (el) el.textContent = text;
    },
    
    refreshWorkspace() {
        // This will be populated by Julia native call or fetch
        // For now, placeholder that can be replaced
        if (window.refreshWorkspaceNative) {
            refreshWorkspaceNative();
        }
    }
};

// Global rendering functions (called from state)

function renderSessions() {
    const el = document.getElementById('tabContainer') || document.getElementById('sessionList');
    if (!el) return;
    
    if (AppState.sessions.length === 0) {
        el.innerHTML = `
            <div class="empty-state" style="padding: 20px;">
                <div class="empty-state-icon">💬</div>
                <span>No sessions</span>
            </div>
        `;
        return;
    }
    
    el.innerHTML = AppState.sessions.map(s => `
        <div class="session-item ${s.id === AppState.currentSession ? 'active' : ''}" 
             onclick="selectSession('${s.id}')"
             title="${Utils.escapeHtml(s.name)}"
        >
            <div class="session-icon">${s.name.charAt(0).toUpperCase()}</div>
            <div class="session-name">${Utils.escapeHtml(s.name)}</div>
            <div class="session-actions">
                <button class="session-action-btn session-close" onclick="event.stopPropagation(); closeSession('${s.id}')" title="Close/Delete">×</button>
            </div>
        </div>
    `).join('');
    
    // Update status bar with current session name
    const sessionInfo = document.getElementById('sessionInfo');
    if (sessionInfo) {
        const current = AppState.sessions.find(s => s.id === AppState.currentSession);
        sessionInfo.textContent = current ? current.name : 'No session';
    }
}

function renderMessages() {
    const el = UI.elements.chatArea;
    if (!el) return;
    
    const hasContent = AppState.messages.length > 0 || 
                       AppState.pendingMessages.size > 0 || 
                       AppState.isStreaming;
    
    if (!hasContent) {
        el.innerHTML = `
            <div class="welcome">
                <div class="welcome-icon">🤖</div>
                <h2>Welcome to Flooty</h2>
                <p>Create a new session to start chatting.</p>
            </div>
        `;
        return;
    }
    
    const wasAtBottom = Utils.isScrolledToBottom(el);
    
    let html = AppState.messages.map((msg, idx) => {
        const role = msg.message?.role || 'unknown';
        const icon = role === 'user' ? '👤' : role === 'assistant' ? '🤖' : '🔧';
        const label = role === 'user' ? 'You' : role === 'assistant' ? 'Assistant' : 'Tool';
        const content = Utils.escapeHtml(msg.message?.content || '');
        
        // Check for images/attachments in the message (from server data)
        const images = msg.images || msg.message?.images;
        const hasImages = images && images.length > 0;
        const attachmentIcon = hasImages ? '📎 ' : '';
        
        // Build content with image indicator
        let contentHtml = content.replace(/\n/g, '<br>');
        if (hasImages) {
            const imgCount = images.length;
            const imgText = imgCount === 1 ? '1 attachment' : `${imgCount} attachments`;
            contentHtml += `<div style="margin-top: 8px; font-size: 0.85em; color: var(--text-muted);">📎 ${imgText}</div>`;
        }
        
        // Inline editing for user messages
        if (msg.isEditing) {
            return `
                <div class="message ${role} editing" data-msg-idx="${idx}">
                    <div class="message-header">${icon} ${label} <span style="color:var(--text-muted);font-size:10px">(Editing - Enter to regenerate)</span></div>
                    <textarea class="message-edit-textarea" 
                        onkeydown="handleEditKey(event, ${idx})">${msg.editText || ''}</textarea>
                </div>
            `;
        }
        
        // Click anywhere on user message to edit
        const clickHandler = role === 'user' 
            ? `onclick="AppState.startEditingMessage(${idx})" style="cursor: text;"` 
            : '';
        
        return `
            <div class="message ${role}" data-msg-idx="${idx}" ${clickHandler}>
                <div class="message-header">${icon} ${label} ${attachmentIcon}</div>
                <div class="message-content">${contentHtml}</div>
            </div>
        `;
    }).join('');
    
    // Render pending messages (optimistic UI)
    AppState.pendingMessages.forEach((pending, id) => {
        const statusIcon = pending.acknowledged ? '✓' : '○';
        const statusClass = pending.acknowledged ? 'acknowledged' : 'pending';
        
        html += `
            <div class="message user ${statusClass}" data-pending-id="${id}">
                <div class="message-header">👤 You <span class="msg-status" title="${pending.acknowledged ? 'Received' : 'Sending...'}">${statusIcon}</span></div>
                <div class="message-content">${Utils.escapeHtml(pending.text).replace(/\n/g, '<br>')}</div>
            </div>
        `;
    });
    
    // Show typing indicator when acknowledged but no response yet
    if (AppState.agentTyping && !AppState.isStreaming) {
        html += `
            <div class="message assistant typing-indicator">
                <div class="message-header">🤖 Assistant</div>
                <div class="typing-dots"><span></span><span></span><span></span></div>
            </div>
        `;
    }
    
    // Streaming content
    if (AppState.isStreaming) {
        html += `
            <div class="message assistant streaming">
                <div class="message-header">🤖 Assistant</div>
                <div class="message-content">${Utils.escapeHtml(AppState.streamingContent)}</div>
                <span class="streaming-indicator">●</span>
            </div>
        `;
    }
    
    el.innerHTML = html;
    
    if (wasAtBottom) {
        el.scrollTop = el.scrollHeight;
    }
}

function updateStreamingUI() {
    // Called during streaming, just re-render
    renderMessages();
}

function renderActivities() {
    const el = UI.elements.activityList;
    if (!el) return;
    
    el.innerHTML = AppState.activities.map(a => `
        <div class="activity-item">
            <span class="time">${a.time}</span>
            <span class="desc">${Utils.escapeHtml(a.description)}</span>
        </div>
    `).join('');
    
    el.scrollTop = el.scrollHeight;
}

function renderWorkspace() {
    const pathEl = UI.elements.workspacePath;
    const listEl = UI.elements.workspaceList;
    
    if (pathEl) pathEl.textContent = AppState.workspacePath;
    if (!listEl) return;
    
    if (AppState.workspaceFiles.length === 0) {
        listEl.innerHTML = `
            <div class="empty-state" style="padding: 20px;">
                <div class="empty-state-icon">📁</div>
                <span>No files</span>
            </div>
        `;
        return;
    }
    
    listEl.innerHTML = AppState.workspaceFiles.map(f => `
        <div class="workspace-item ${f.isDir ? 'dir' : 'file'}" title="${Utils.escapeHtml(f.path)}">
            <span class="icon">${f.isDir ? '📁' : '📄'}</span>
            <span>${Utils.escapeHtml(f.name)}</span>
        </div>
    `).join('');
}

function refreshWorkspace() {
    // This should be implemented in Julia and called via WebUI binding
    // For now, placeholder that logs
    Utils.log('Refreshing workspace...');
    if (window.refreshWorkspaceNative) {
        refreshWorkspaceNative();
    } else {
        Utils.log('refreshWorkspaceNative not available');
    }
}

function showToolModal(tool) {
    const modal = UI.elements.toolModal;
    const content = UI.elements.toolContent;
    if (!modal || !content) return;
    
    content.innerHTML = `
        <p><strong>${Utils.escapeHtml(tool.tool_name)}</strong></p>
        <pre>${Utils.escapeHtml(JSON.stringify(tool.arguments, null, 2))}</pre>
    `;
    
    modal.classList.remove('hidden');
}

function hideToolModal() {
    const modal = UI.elements.toolModal;
    if (modal) modal.classList.add('hidden');
}

// User actions

function selectSession(sessionId) {
    Protocol.switchSession(sessionId);
    AppState.addActivity('Switching session...');
}

function closeSession(sessionId) {
    Protocol.closeSession(sessionId);
}

function hideSession(sessionId) {
    // Just switch to another session, don't close
    const otherSession = AppState.sessions.find(s => s.id !== sessionId);
    if (otherSession) {
        selectSession(otherSession.id);
    } else {
        // If no other session, create one
        newSession();
    }
}

function switchTab(direction) {
    const sessions = AppState.sessions;
    if (sessions.length === 0) return;
    
    const currentIndex = sessions.findIndex(s => s.id === AppState.currentSession);
    let newIndex;
    
    if (direction === 'next') {
        newIndex = (currentIndex + 1) % sessions.length;
    } else {
        newIndex = (currentIndex - 1 + sessions.length) % sessions.length;
    }
    
    selectSession(sessions[newIndex].id);
}

function sendMessage() {
    const input = UI.elements.userInput;
    if (!input) return;
    
    const text = input.value.trim();
    const hasAttachments = AppState.attachments.length > 0;
    
    if (!text && !hasAttachments) return;
    
    if (!AppState.currentSession) {
        Protocol.createSession('New Session', AppState.currentProvider, AppState.currentModel);
        return;
    }
    
    // Generate a temporary ID for this message
    const tempId = Utils.generateId();
    
    // Build message text
    const messageText = text || (hasAttachments ? '[Attachments]' : '');
    
    // Add to pending messages (optimistic UI)
    AppState.addPendingMessage(tempId, messageText);
    
    // Send to server with attachments (NvDialog loads content directly)
    const attachmentsForServer = hasAttachments ? AppState.attachments.map(a => ({
        name: a.name,
        path: a.path,
        size: a.size,
        type: a.type,
        content: a.content
    })) : [];
    
    Protocol.sendMessage(text, AppState.currentSession, attachmentsForServer);
    
    // Clear input and attachments
    input.value = '';
    if (input.style) input.style.height = 'auto';
    AppState.clearAttachments();
    
    Utils.log('Message sent');
}

// File attachment handling using server-side file browser
function openFileDialog() {
    if (!AppState.isConnected) {
        showStatus('Not connected to server', 'error');
        return;
    }
    
    // Request files from server - will trigger files_list response
    Protocol.listFiles('');
    Utils.log('Requested file list from server');
}

function handleFileSelect(event) {
    // Legacy fallback - not used with server-side file browser
    Utils.log('Legacy file select not supported, use openFileDialog');
}

function renderAttachments() {
    const container = document.getElementById('attachmentPreview');
    if (!container) return;
    
    if (AppState.attachments.length === 0) {
        container.style.display = 'none';
        return;
    }
    
    container.style.display = 'flex';
    container.style.flexWrap = 'wrap';
    container.style.gap = '8px';
    container.innerHTML = AppState.attachments.map(att => {
        const styles = 'display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: var(--bg-panel); border: 1px solid var(--border); border-radius: 6px; font-size: 12px; color: var(--text-secondary);';
        if (att.isImage) {
            return `
                <div class="attachment-item" data-id="${att.id}" style="${styles}">
                    <span class="file-icon">🖼️</span>
                    <span class="file-name" title="${Utils.escapeHtml(att.name)}" style="max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${Utils.escapeHtml(att.name)}</span>
                    <button onclick="removeAttachment('${att.id}')" title="Remove" style="background: none; border: none; color: var(--text-muted); font-size: 14px; cursor: pointer; padding: 0 2px;">×</button>
                </div>
            `;
        }
        return `
            <div class="attachment-item" data-id="${att.id}" style="${styles}">
                <span class="file-icon">📎</span>
                <span class="file-name" title="${Utils.escapeHtml(att.name)}" style="max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${Utils.escapeHtml(att.name)}</span>
                <button onclick="removeAttachment('${att.id}')" title="Remove" style="background: none; border: none; color: var(--text-muted); font-size: 14px; cursor: pointer; padding: 0 2px;">×</button>
            </div>
        `;
    }).join('');
}

function removeAttachment(id) {
    AppState.removeAttachment(id);
}

// Settings modal functions
function openSettings() {
    const modal = document.getElementById('settingsModal');
    if (modal) {
        modal.classList.remove('hidden');
        // Load current values
        document.getElementById('settingHost').value = CONFIG.WS_URL.replace('ws://', '').split(':')[0] || 'localhost';
        document.getElementById('settingPort').value = CONFIG.WS_URL.split(':')[2] || '8081';
    }
}

function closeSettings() {
    const modal = document.getElementById('settingsModal');
    if (modal) modal.classList.add('hidden');
}

function switchSettingsTab(tabId, event) {
    // Update tab buttons
    document.querySelectorAll('.settings-tabs .tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    if (event && event.target) {
        event.target.classList.add('active');
    }
    
    // Update tab contents
    document.querySelectorAll('.settings-tab-content').forEach(content => {
        content.classList.remove('active');
    });
    const tabContent = document.getElementById(`settings-${tabId}`);
    if (tabContent) tabContent.classList.add('active');
}

function updateThemeSetting(key, value) {
    AppState.themeSettings[key] = value;
    applyThemeSettings();
    
    // Update display values
    const displayEl = document.getElementById(`${key}Value`);
    if (displayEl) {
        if (key === 'opacity') displayEl.textContent = value;
        else if (key === 'blur') displayEl.textContent = `${value}px`;
        else if (key === 'saturation') displayEl.textContent = `${value}%`;
    }
}

function applyThemePreset(preset) {
    const presets = {
        default: { opacity: 0.65, blur: 20, saturation: 130 },
        dark: { opacity: 0.85, blur: 10, saturation: 100 },
        light: { opacity: 0.75, blur: 30, saturation: 110 },
        'high-contrast': { opacity: 0.95, blur: 0, saturation: 150 }
    };
    
    const settings = presets[preset] || presets.default;
    
    // Update AppState
    Object.assign(AppState.themeSettings, settings);
    
    // Update sliders
    document.getElementById('opacitySlider').value = settings.opacity;
    document.getElementById('blurSlider').value = settings.blur;
    document.getElementById('saturationSlider').value = settings.saturation;
    
    // Update display values
    document.getElementById('opacityValue').textContent = settings.opacity;
    document.getElementById('blurValue').textContent = settings.blur + 'px';
    document.getElementById('saturationValue').textContent = settings.saturation + '%';
    
    // Apply settings
    applyThemeSettings();
    
    // Update active button
    document.querySelectorAll('.theme-preset-btn').forEach(btn => {
        btn.classList.toggle('active', btn.textContent.toLowerCase().replace(' ', '-') === preset);
    });
    
    showStatus(`Theme: ${preset}`, 'success');
}

function applyThemeSettings() {
    const settings = AppState.themeSettings;
    const bg = document.getElementById('appBackground');
    if (bg) {
        bg.style.backdropFilter = `blur(${settings.blur || 20}px) saturate(${settings.saturation || 130}%)`;
        bg.style.background = `rgba(0, 0, 0, ${settings.opacity || 0.65})`;
    }
    document.documentElement.style.setProperty('--radius', `${settings.radius || 12}px`);
}

// Keyboard shortcuts help modal
function showKeyboardShortcuts() {
    const shortcuts = [
        { keys: ['Enter'], desc: 'Send message' },
        { keys: ['Shift', 'Enter'], desc: 'New line in message' },
        { keys: ['Ctrl/Cmd', 'Enter'], desc: 'Send message (alternative)' },
        { keys: ['Ctrl/Cmd', 'T'], desc: 'New session' },
        { keys: ['Ctrl/Cmd', 'W'], desc: 'Close current session' },
        { keys: ['Ctrl', 'Tab'], desc: 'Next session' },
        { keys: ['Ctrl', 'Shift', 'Tab'], desc: 'Previous session' },
        { keys: ['Ctrl/Cmd', 'Shift', 'A'], desc: 'Attach files' },
        { keys: ['F2'], desc: 'Toggle session panel' },
        { keys: ['Ctrl/Cmd', '/'], desc: 'Show keyboard shortcuts' },
        { keys: ['Escape'], desc: 'Close modal/cancel' }
    ];
    
    const html = `
        <div class="modal" id="shortcutsModal" style="z-index: 10001;" onclick="if(event.target === this) hideKeyboardShortcuts()">
            <div class="modal-content" style="max-width: 450px;">
                <div class="modal-header">
                    <h3>⌨️ Keyboard Shortcuts</h3>
                    <button class="modal-close" onclick="hideKeyboardShortcuts()">×</button>
                </div>
                <div class="modal-body keyboard-shortcuts-modal">
                    <div class="shortcut-list">
                        ${shortcuts.map(s => `
                            <div class="shortcut-item">
                                <span>${s.desc}</span>
                                <div class="shortcut-key">
                                    ${s.keys.map(k => `<kbd>${k}</kbd>`).join('')}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn-secondary" onclick="hideKeyboardShortcuts()">Close</button>
                </div>
            </div>
        </div>
    `;
    
    // Remove existing modal if any
    const existing = document.getElementById('shortcutsModal');
    if (existing) existing.remove();
    
    // Add new modal
    document.body.insertAdjacentHTML('beforeend', html);
}

function hideKeyboardShortcuts() {
    const modal = document.getElementById('shortcutsModal');
    if (modal) modal.remove();
}

// Status message toast
function showStatus(message, type = 'info', duration = 3000) {
    const toast = document.createElement('div');
    toast.className = `status-message-toast ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    
    // Trigger reflow
    toast.offsetHeight;
    toast.classList.add('show');
    
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

// Scroll to bottom button
function setupScrollToBottom() {
    const chatArea = document.getElementById('chatArea');
    if (!chatArea) return;
    
    let btn = document.getElementById('scrollToBottomBtn');
    if (!btn) {
        btn = document.createElement('button');
        btn.id = 'scrollToBottomBtn';
        btn.className = 'scroll-to-bottom';
        btn.innerHTML = '↓';
        btn.title = 'Scroll to bottom';
        btn.onclick = () => {
            chatArea.scrollTop = chatArea.scrollHeight;
        };
        chatArea.parentElement.style.position = 'relative';
        chatArea.parentElement.appendChild(btn);
    }
    
    chatArea.addEventListener('scroll', () => {
        const isNearBottom = Utils.isScrolledToBottom(chatArea, 200);
        btn.classList.toggle('visible', !isNearBottom);
    });
}

// Focus mode toggle
let focusMode = false;
function toggleFocusMode() {
    focusMode = !focusMode;
    document.body.classList.toggle('focus-mode', focusMode);
    showStatus(focusMode ? 'Focus mode enabled' : 'Focus mode disabled', 'info');
}

function allowTool() {
    if (!AppState.currentTool || !AppState.currentSession) return;
    
    // Update modal to show processing state instead of hiding
    const content = UI.elements.toolContent;
    if (content) {
        content.innerHTML = `
            <p><strong>Processing: ${Utils.escapeHtml(AppState.currentTool.tool_name)}</strong></p>
            <p>⏳ Waiting for result...</p>
        `;
    }
    
    Protocol.executeTool(
        AppState.currentSession,
        AppState.currentTool.tool_call_id,
        AppState.currentTool.tool_name,
        AppState.currentTool.arguments,
        true
    );
}

function denyTool() {
    if (!AppState.currentTool || !AppState.currentSession) return;
    
    Protocol.executeTool(
        AppState.currentSession,
        AppState.currentTool.tool_call_id,
        AppState.currentTool.tool_name,
        AppState.currentTool.arguments,
        false
    );
    hideToolModal();
}

function newSession() {
    Protocol.createSession('New Session', AppState.currentProvider, AppState.currentModel);
}

// Message editing functions
function handleEditKey(e, idx) {
    if (e.key === 'Enter' && !e.shiftKey) {
        // Enter = edit and regenerate (default action)
        e.preventDefault();
        regenerateEdit(idx);
    } else if (e.key === 'Escape') {
        // Escape cancels
        e.preventDefault();
        cancelEdit(idx);
    }
    // Shift+Enter inserts newline (default textarea behavior)
}

function saveEdit(idx) {
    const textarea = document.querySelector(`.message[data-msg-idx="${idx}"] .message-edit-textarea`);
    if (textarea && AppState.currentSession) {
        const newContent = textarea.value;
        if (AppState.messages[idx]) {
            AppState.messages[idx].content = newContent;
            AppState.messages[idx].message = { ...AppState.messages[idx].message, content: newContent };
            AppState.messages[idx].isEditing = false;
        }
        Protocol.editMessage(AppState.currentSession, idx, newContent);
        if (window.renderMessages) renderMessages();
    }
}

function regenerateEdit(idx) {
    const textarea = document.querySelector(`.message[data-msg-idx="${idx}"] .message-edit-textarea`);
    if (textarea && AppState.currentSession) {
        // Update the message content locally and exit edit mode
        const newContent = textarea.value;
        if (AppState.messages[idx]) {
            AppState.messages[idx].content = newContent;
            AppState.messages[idx].message = { ...AppState.messages[idx].message, content: newContent };
            AppState.messages[idx].isEditing = false;
        }
        Protocol.editAndRegenerate(AppState.currentSession, idx, newContent);
        if (window.renderMessages) renderMessages();
    }
}

function cancelEdit(idx) {
    AppState.cancelEditingMessage(idx);
    if (window.renderMessages) renderMessages();
}

// Input handling functions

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

// Toggle Session Panel
function toggleSessionPanel() {
    AppState.toggleSessionPanel();
}

function toggleSessionPanelUI() {
    const panel = document.getElementById('sessionTabs');
    const btn = document.querySelector('.panel-toggle');
    if (!panel) return;
    
    if (AppState.sessionPanelVisible) {
        panel.classList.remove('collapsed');
        if (btn) btn.textContent = '◀';
    } else {
        panel.classList.add('collapsed');
        if (btn) btn.textContent = '▶';
    }
}

// Model selector functions
let modelDropdownOpen = false;

function toggleModelDropdown() {
    modelDropdownOpen = !modelDropdownOpen;
    const dropdown = document.getElementById('modelDropdown');
    if (dropdown) {
        dropdown.classList.toggle('open', modelDropdownOpen);
    }
    if (modelDropdownOpen) {
        Protocol.listModels(AppState.currentProvider);
    }
}

function filterModels(filterText) {
    const filtered = AppState.availableModels.filter(m => 
        m.name.toLowerCase().includes(filterText.toLowerCase())
    );
    renderModelDropdown(filtered);
}

function renderModelDropdown(models) {
    const el = document.getElementById('dropdownContent');
    if (!el) return;
    
    if (models.length === 0) {
        el.innerHTML = '<div class="model-option">No models available</div>';
        return;
    }
    
    // Group by provider
    const byProvider = {};
    models.forEach(m => {
        if (!byProvider[m.provider]) byProvider[m.provider] = [];
        byProvider[m.provider].push(m);
    });
    
    let html = '';
    for (const [provider, providerModels] of Object.entries(byProvider)) {
        html += `<div class="model-group-header">— ${provider} —</div>`;
        providerModels.forEach(m => {
            html += `<div class="model-option" onclick="selectModel('${m.name}', '${m.provider}')">${Utils.escapeHtml(m.name)}</div>`;
        });
    }
    
    el.innerHTML = html;
}

function selectModel(modelName, provider) {
    AppState.currentModel = modelName;
    AppState.currentProvider = provider;
    
    // Update UI immediately
    const btn = document.getElementById('selectedModelName');
    if (btn) btn.textContent = modelName || 'Select Model';
    
    // Update status bar
    const statusBar = document.getElementById('modelDisplay');
    if (statusBar) statusBar.textContent = `${provider || 'ollama'}/${modelName || 'none'}`;
    
    // Close dropdown
    modelDropdownOpen = false;
    const dropdown = document.getElementById('modelDropdown');
    if (dropdown) dropdown.classList.remove('open');
    
    // Set model on server if session exists
    if (AppState.currentSession) {
        Protocol.setModel(AppState.currentSession, modelName, provider);
    }
}



// Read file content via Julia WebUI binding
async function readFileContent(path) {
    return new Promise((resolve) => {
        if (typeof window.sendToJulia !== 'function') {
            resolve('');
            return;
        }
        
        try {
            const promise = window.sendToJulia(JSON.stringify({
                type: 'read_file',
                path: path
            }));
            
            // Handle Promise
            if (promise && typeof promise.then === 'function') {
                promise.then(result => {
                    try {
                        const parsed = JSON.parse(result);
                        resolve(parsed.success && parsed.exists ? parsed.content : '');
                    } catch (e) {
                        resolve('');
                    }
                }).catch(() => resolve(''));
            } else if (typeof promise === 'string') {
                // Synchronous result
                const parsed = JSON.parse(promise);
                resolve(parsed.success && parsed.exists ? parsed.content : '');
            } else {
                resolve('');
            }
        } catch (e) {
            resolve('');
        }
    });
}

// Current diff view state
let currentDiffText = '';
let currentDiffViewMode = 'unified'; // 'unified' or 'split'

// Parse unified diff and render it (unified view by default)
function renderUnifiedDiff(diffText) {
    console.log('[renderUnifiedDiff] Input:', JSON.stringify(diffText));
    if (!diffText || diffText.length === 0) {
        console.log('[renderUnifiedDiff] Empty diffText, returning no changes');
        return '<div class="diff-line-row"><em>No changes</em></div>';
    }
    
    const lines = diffText.split('\n');
    console.log('[renderUnifiedDiff] Lines count:', lines.length);
    console.log('[renderUnifiedDiff] First 5 lines:', lines.slice(0, 5));
    
    let html = '';
    let inHunk = false;
    let oldLineNum = 0;
    let newLineNum = 0;
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        
        if (line.startsWith('---')) {
            console.log('[renderUnifiedDiff] Found --- header');
            html += `<div class="diff-line header">${Utils.escapeHtml(line)}</div>`;
        } else if (line.startsWith('+++')) {
            console.log('[renderUnifiedDiff] Found +++ header');
            html += `<div class="diff-line header">${Utils.escapeHtml(line)}</div>`;
        } else if (line.startsWith('@@')) {
            console.log('[renderUnifiedDiff] Found hunk header:', line);
            const match = line.match(/@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
            if (match) {
                oldLineNum = parseInt(match[1]);
                newLineNum = parseInt(match[3]);
                console.log('[renderUnifiedDiff] Line nums:', oldLineNum, newLineNum);
            }
            html += `<div class="diff-line header">${Utils.escapeHtml(line)}</div>`;
            inHunk = true;
        } else if (inHunk && line.length > 0) {
            const marker = line[0];
            const content = line.substring(1);
            
            if (marker === ' ') {
                html += `<div class="diff-line-row context">` +
                    `<span class="diff-line-number old">${oldLineNum}</span>` +
                    `<span class="diff-line-number new">${newLineNum}</span>` +
                    `<span class="diff-line-content">${Utils.escapeHtml(content)}</span>` +
                    `</div>`;
                oldLineNum++;
                newLineNum++;
            } else if (marker === '-') {
                html += `<div class="diff-line-row removed">` +
                    `<span class="diff-line-number old">${oldLineNum}</span>` +
                    `<span class="diff-line-number new"></span>` +
                    `<span class="diff-line-content">${Utils.escapeHtml(content)}</span>` +
                    `</div>`;
                oldLineNum++;
            } else if (marker === '+') {
                html += `<div class="diff-line-row added">` +
                    `<span class="diff-line-number old"></span>` +
                    `<span class="diff-line-number new">${newLineNum}</span>` +
                    `<span class="diff-line-content">${Utils.escapeHtml(content)}</span>` +
                    `</div>`;
                newLineNum++;
            } else {
                html += `<div class="diff-line-row">` +
                    `<span class="diff-line-content">${Utils.escapeHtml(line)}</span>` +
                    `</div>`;
            }
        } else if (line.length === 0 && inHunk) {
            html += `<div class="diff-line-row context">` +
                `<span class="diff-line-number old">${oldLineNum}</span>` +
                `<span class="diff-line-number new">${newLineNum}</span>` +
                `<span class="diff-line-content">&nbsp;</span>` +
                `</div>`;
            oldLineNum++;
            newLineNum++;
        }
    }
    
    console.log('[renderUnifiedDiff] Output HTML length:', html.length);
    return html || '<div class="diff-line-row"><em>No diff to display</em></div>';
}

// Render split view (side-by-side) with synchronized scroll
function renderSplitDiff(diffText) {
    if (!diffText || diffText.length === 0) {
        return '<div class="diff-split-view"><div class="diff-split-pane old"><em>No old content</em></div><div class="diff-split-pane new"><em>No new content</em></div></div>';
    }
    
    const lines = diffText.split('\n');
    let oldHtml = '';
    let newHtml = '';
    let inHunk = false;
    let oldLineNum = 0;
    let newLineNum = 0;
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        
        if (line.startsWith('---') || line.startsWith('+++') || line.startsWith('@@')) {
            const match = line.match(/@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
            if (match) {
                oldLineNum = parseInt(match[1]);
                newLineNum = parseInt(match[3]);
            }
            inHunk = line.startsWith('@@');
            continue;
        }
        
        if (!inHunk || line.length === 0) continue;
        
        const marker = line[0];
        const content = Utils.escapeHtml(line.substring(1)) || '&nbsp;';
        
        if (marker === ' ') {
            // Context - show on both sides
            const row = `<div class="diff-split-row"><span class="diff-line-number">${oldLineNum}</span><span class="diff-line-content">${content}</span></div>`;
            oldHtml += row;
            newHtml += `<div class="diff-split-row"><span class="diff-line-number">${newLineNum}</span><span class="diff-line-content">${content}</span></div>`;
            oldLineNum++;
            newLineNum++;
        } else if (marker === '-') {
            // Removed - only on left
            oldHtml += `<div class="diff-split-row removed"><span class="diff-line-number">${oldLineNum}</span><span class="diff-line-content">${content}</span></div>`;
            newHtml += `<div class="diff-split-row empty"><span class="diff-line-number"></span><span class="diff-line-content">&nbsp;</span></div>`;
            oldLineNum++;
        } else if (marker === '+') {
            // Added - only on right
            oldHtml += `<div class="diff-split-row empty"><span class="diff-line-number"></span><span class="diff-line-content">&nbsp;</span></div>`;
            newHtml += `<div class="diff-split-row added"><span class="diff-line-number">${newLineNum}</span><span class="diff-line-content">${content}</span></div>`;
            newLineNum++;
        }
    }
    
    // Wrap in synchronized split view
    return `<div class="diff-split-scroll-container">
        <div class="diff-split-view">
            <div class="diff-split-side old">${oldHtml || '<em>No old content</em>'}</div>
            <div class="diff-split-side new">${newHtml || '<em>No new content</em>'}</div>
        </div>
    </div>`;
}

// Toggle diff view mode
function toggleDiffView(mode) {
    currentDiffViewMode = mode;
    const diffEl = document.getElementById('diffContent');
    const unifiedBtn = document.getElementById('diffBtnUnified');
    const splitBtn = document.getElementById('diffBtnSplit');
    
    if (unifiedBtn) unifiedBtn.classList.toggle('active', mode === 'unified');
    if (splitBtn) splitBtn.classList.toggle('active', mode === 'split');
    
    if (diffEl) {
        if (mode === 'unified') {
            diffEl.innerHTML = renderUnifiedDiff(currentDiffText);
        } else {
            diffEl.innerHTML = renderSplitDiff(currentDiffText);
        }
    }
}

// Main diff view function - receives pre-formatted unified diff from Julia
async function showDiffView(toolCall) {
    console.log('[UI] showDiffView called with:', toolCall);
    console.log('[UI] toolCall.arguments:', toolCall.arguments);
    console.log('[UI] toolCall.tool_name:', toolCall.tool_name);
    currentDiffToolCall = toolCall;
    currentDiffViewMode = 'unified'; // Reset to unified by default
    
    const path = toolCall.arguments.path;
    const isEdit = toolCall.tool_name === 'edit';
    
    const modal = document.getElementById('diffModal');
    if (!modal) return;
    
    const pathEl = document.getElementById('diffPath');
    const diffEl = document.getElementById('diffContent');
    
    // Show loading with toggle buttons
    if (pathEl) {
        pathEl.innerHTML = `<span>${isEdit ? 'Edit' : 'New'}: ${Utils.escapeHtml(path)}</span>` +
            `<div class="diff-toggle">` +
            `<button id="diffBtnUnified" class="active" onclick="toggleDiffView('unified')">Unified</button>` +
            `<button id="diffBtnSplit" onclick="toggleDiffView('split')">Split</button>` +
            `</div>`;
    }
    if (diffEl) {
        diffEl.innerHTML = '<div class="diff-line-row"><em>Loading diff...</em></div>';
    }
    
    modal.classList.remove('hidden');
    
    // Get unified diff from Julia
    let diffText = '';
    try {
        // For 'edit' tool, always read old content. For 'write' tool, read old content only if file exists
        let oldContent = '';
        if (isEdit) {
            oldContent = await readFileContent(path);
        } else {
            // For new files, try to read existing content (file might exist)
            const fileCheck = await readFileContent(path);
            if (fileCheck.length > 0) {
                oldContent = fileCheck;
                console.log('[Diff] File exists, read old content:', oldContent.length, 'chars');
            }
        }
        const newContent = toolCall.arguments.content || '';
        console.log('[Diff] path:', path);
        console.log('[Diff] isEdit:', isEdit);
        console.log('[Diff] oldContent length:', oldContent.length);
        console.log('[Diff] newContent length:', newContent.length);
        console.log('[Diff] newContent preview:', newContent.substring(0, 100));
        const result = await getUnifiedDiffFromJulia(path, oldContent, newContent);
        console.log('[Diff] Julia result:', result);
        console.log('[Diff] result.success:', result?.success);
        console.log('[Diff] result.diff exists:', result?.hasOwnProperty('diff'));
        console.log('[Diff] result.diff length:', result?.diff?.length);
        if (result.success && result.diff) {
            diffText = result.diff;
            currentDiffText = diffText;
            console.log('[Diff] diffText assigned, length:', diffText.length);
        } else {
            console.log('[Diff] No valid diff in result');
        }
    } catch (e) {
        console.error('Failed to get diff:', e);
    }
    
    // Render the diff in current view mode
    console.log('[Diff] Rendering diffText:', diffText.substring(0, 200));
    if (diffEl) {
        if (currentDiffViewMode === 'unified') {
            diffEl.innerHTML = renderUnifiedDiff(diffText);
        } else {
            diffEl.innerHTML = renderSplitDiff(diffText);
        }
        console.log('[Diff] Rendered HTML length:', diffEl.innerHTML.length);
    }
}

// Get unified diff from Julia via WebUI binding
function getUnifiedDiffFromJulia(path, oldContent, newContent) {
    return new Promise((resolve) => {
        if (typeof window.sendToJulia !== 'function') {
            resolve({ success: false, error: 'sendToJulia not available' });
            return;
        }
        
        try {
            // WebUI bindings return a Promise that resolves with the response
            const promise = window.sendToJulia(JSON.stringify({
                type: 'get_diff',
                path: path,
                old_content: oldContent,
                new_content: newContent
            }));
            
            console.log('[Diff] Raw promise:', promise);
            console.log('[Diff] promise type:', typeof promise);
            console.log('[Diff] Is thenable:', promise && typeof promise.then === 'function');
            
            // Handle the Promise
            if (promise && typeof promise.then === 'function') {
                promise.then(response => {
                    console.log('[Diff] Promise resolved, response type:', typeof response);
                    console.log('[Diff] Response preview:', String(response).substring(0, 200));
                    
                    if (typeof response === 'string') {
                        try {
                            const parsed = JSON.parse(response);
                            resolve(parsed);
                        } catch (e) {
                            console.error('[Diff] JSON parse error:', e);
                            resolve({ success: false, error: 'JSON parse error: ' + e.message });
                        }
                    } else if (typeof response === 'object' && response !== null) {
                        resolve(response);
                    } else {
                        resolve({ success: false, error: 'Unexpected response type: ' + typeof response });
                    }
                }).catch(err => {
                    console.error('[Diff] Promise rejected:', err);
                    resolve({ success: false, error: String(err) });
                });
            } else {
                // Synchronous result (unlikely with WebUI)
                if (typeof promise === 'string') {
                    try {
                        const parsed = JSON.parse(promise);
                        resolve(parsed);
                    } catch (e) {
                        resolve({ success: false, error: 'JSON parse error: ' + e.message });
                    }
                } else {
                    resolve({ success: false, error: 'Unexpected sync result type: ' + typeof promise });
                }
            }
        } catch (e) {
            console.error('[Diff] Exception:', e);
            resolve({ success: false, error: e.message });
        }
    });
}

function hideDiffModal() {
    const modal = document.getElementById('diffModal');
    if (modal) modal.classList.add('hidden');
    currentDiffToolCall = null;
}

function approveDiffTool() {
    if (!currentDiffToolCall || !AppState.currentSession) {
        hideDiffModal();
        return;
    }
    
    Protocol.executeTool(
        AppState.currentSession,
        currentDiffToolCall.tool_call_id,
        currentDiffToolCall.tool_name,
        currentDiffToolCall.arguments,
        true
    );
    
    hideDiffModal();
}

function denyDiffTool() {
    if (!currentDiffToolCall || !AppState.currentSession) {
        hideDiffModal();
        return;
    }
    
    Protocol.executeTool(
        AppState.currentSession,
        currentDiffToolCall.tool_call_id,
        currentDiffToolCall.tool_name,
        currentDiffToolCall.arguments,
        false
    );
    
    hideDiffModal();
}

// Expose globally
window.toggleModelDropdown = toggleModelDropdown;
window.filterModels = filterModels;
window.renderModelDropdown = renderModelDropdown;
window.selectModel = selectModel;
window.UI = UI;
window.renderSessions = renderSessions;
window.renderMessages = renderMessages;
window.updateStreamingUI = updateStreamingUI;
window.renderActivities = renderActivities;
window.renderWorkspace = renderWorkspace;
window.showToolModal = showToolModal;
window.hideToolModal = hideToolModal;
window.refreshWorkspace = refreshWorkspace;
window.selectSession = selectSession;
window.closeSession = closeSession;
window.hideSession = hideSession;
window.switchTab = switchTab;
window.sendMessage = sendMessage;
window.allowTool = allowTool;
window.denyTool = denyTool;
window.newSession = newSession;

// Message editing exports
window.handleEditKey = handleEditKey;
window.saveEdit = saveEdit;
window.regenerateEdit = regenerateEdit;
window.cancelEdit = cancelEdit;

// Diff view exports
window.showDiffView = showDiffView;
window.hideDiffModal = hideDiffModal;
window.approveDiffTool = approveDiffTool;
window.denyDiffTool = denyDiffTool;
window.toggleDiffView = toggleDiffView;
window.renderUnifiedDiff = renderUnifiedDiff;
window.renderSplitDiff = renderSplitDiff;
window.getUnifiedDiffFromJulia = getUnifiedDiffFromJulia;
window.readFileContent = readFileContent;

// Attachment exports
window.handleFileSelect = handleFileSelect;
window.renderAttachments = renderAttachments;
window.removeAttachment = removeAttachment;
window.openFileDialog = openFileDialog;

// Settings exports
window.openSettings = openSettings;
window.closeSettings = closeSettings;
window.switchSettingsTab = switchSettingsTab;
window.updateThemeSetting = updateThemeSetting;
window.applyThemeSettings = applyThemeSettings;
window.applyThemePreset = applyThemePreset;

// Keyboard shortcuts exports
window.showKeyboardShortcuts = showKeyboardShortcuts;
window.hideKeyboardShortcuts = hideKeyboardShortcuts;

// UI utilities exports
// File browser modal
let currentFileBrowserPath = '';
let currentFileBrowserFiles = [];

function showFileBrowser(files, path) {
    currentFileBrowserPath = path || '';
    currentFileBrowserFiles = files || [];
    
    const modal = document.getElementById('fileBrowserModal');
    if (!modal) {
        createFileBrowserModal();
    }
    
    renderFileBrowser();
    
    const modalEl = document.getElementById('fileBrowserModal');
    if (modalEl) modalEl.classList.remove('hidden');
}

function hideFileBrowser() {
    const modal = document.getElementById('fileBrowserModal');
    if (modal) modal.classList.add('hidden');
}

function createFileBrowserModal() {
    const html = `
        <div class="modal" id="fileBrowserModal" style="z-index: 10002;" onclick="if(event.target === this) hideFileBrowser()">
            <div class="modal-content" style="max-width: 600px; max-height: 80vh; display: flex; flex-direction: column;">
                <div class="modal-header">
                    <h3>Select File</h3>
                    <button class="modal-close" onclick="hideFileBrowser()">×</button>
                </div>
                <div class="modal-body" style="flex: 1; overflow-y: auto; padding: 0;">
                    <div id="fileBrowserPath" style="padding: 12px 16px; border-bottom: 1px solid var(--border); font-family: monospace; font-size: 12px; color: var(--text-secondary);"></div>
                    <div id="fileBrowserList"></div>
                </div>
                <div class="modal-footer" style="border-top: 1px solid var(--border); padding: 12px 16px;">
                    <button class="btn btn-secondary" onclick="fileBrowserGoUp()">Up</button>
                    <button class="btn btn-secondary" onclick="hideFileBrowser()">Cancel</button>
                </div>
            </div>
        </div>
    `;
    
    document.body.insertAdjacentHTML('beforeend', html);
    
    // Add styles if not already present
    if (!document.getElementById('fileBrowserStyles')) {
        const styles = document.createElement('style');
        styles.id = 'fileBrowserStyles';
        styles.textContent = `
            .file-browser-item {
                padding: 10px 16px;
                cursor: pointer;
                display: flex;
                align-items: center;
                gap: 10px;
                border-bottom: 1px solid var(--border);
                transition: background 0.15s;
            }
            .file-browser-item:hover {
                background: var(--bg-hover);
            }
            .file-browser-item:last-child {
                border-bottom: none;
            }
            .file-browser-icon {
                width: 20px;
                height: 20px;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 14px;
            }
            .file-browser-name {
                flex: 1;
                font-size: 14px;
            }
            .file-browser-meta {
                font-size: 11px;
                color: var(--text-secondary);
            }
            .file-browser-item.directory {
                font-weight: 500;
            }
            .file-browser-item.selected {
                background: var(--accent-primary);
                color: white;
            }
            .file-browser-item.selected .file-browser-meta {
                color: rgba(255,255,255,0.8);
            }
        `;
        document.head.appendChild(styles);
    }
}

function renderFileBrowser() {
    const pathEl = document.getElementById('fileBrowserPath');
    const listEl = document.getElementById('fileBrowserList');
    
    if (pathEl) pathEl.textContent = currentFileBrowserPath || '/';
    if (!listEl) return;
    
    if (!currentFileBrowserFiles || currentFileBrowserFiles.length === 0) {
        listEl.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-secondary);">Empty directory</div>';
        return;
    }
    
    listEl.innerHTML = currentFileBrowserFiles.map(file => {
        const isDir = file.is_dir;
        const icon = isDir ? '📁' : getFileIcon(file.mime || '');
        const sizeStr = isDir ? '' : formatFileSize(file.size);
        return `
            <div class="file-browser-item ${isDir ? 'directory' : ''}" onclick="fileBrowserSelect('${escapeHtml(file.path)}', ${isDir})">
                <span class="file-browser-icon">${icon}</span>
                <span class="file-browser-name">${escapeHtml(file.name)}</span>
                ${sizeStr ? `<span class="file-browser-meta">${sizeStr}</span>` : ''}
            </div>
        `;
    }).join('');
}

function getFileIcon(mime) {
    if (mime.startsWith('image/')) return '🖼️';
    if (mime.startsWith('text/')) return '📝';
    if (mime === 'inode/directory') return '📁';
    return '📄';
}

function formatFileSize(bytes) {
    if (bytes === 0) return '';
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log10(bytes) / 3);
    return (bytes / Math.pow(1024, i)).toFixed(1) + ' ' + sizes[i];
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function fileBrowserSelect(path, isDir) {
    if (isDir) {
        // Navigate into directory
        Protocol.listFiles(path);
    } else {
        // Select file - read it using sendToJulia (direct response, not WebSocket)
        readFileViaJulia(path);
        hideFileBrowser();
    }
}

async function readFileViaJulia(path) {
    if (typeof window.sendToJulia !== 'function') {
        Utils.error('sendToJulia not available');
        console.error('[DEBUG] sendToJulia is not a function. Available:', Object.keys(window).filter(k => k.toLowerCase().includes('send')));
        return;
    }
    
    console.log('[DEBUG] readFileViaJulia called with path:', path);
    
    try {
        const result = await window.sendToJulia(JSON.stringify({
            type: 'read_file_for_attachment',
            path: path
        }));
        
        console.log('[DEBUG] sendToJulia result:', result);
        
        const response = typeof result === 'string' ? JSON.parse(result) : result;
        
        if (response.success) {
            const attachment = {
                id: Utils.generateId(),
                name: response.filename,
                path: response.path,
                size: response.size,
                type: response.mime,
                content: response.content,
                isImage: response.is_image
            };
            
            AppState.attachments.push(attachment);
            renderAttachments();
            showStatus(`Attached: ${response.filename}`, 'success');
            Utils.log('File selected:', response.path);
        } else {
            Utils.error('Failed to read file:', response.error);
            showStatus(`Error: ${response.error}`, 'error');
        }
    } catch (e) {
        Utils.error('Read file error:', e);
        showStatus('Failed to read file', 'error');
    }
}

function fileBrowserGoUp() {
    if (!currentFileBrowserPath || currentFileBrowserPath === '/') return;
    const parent = currentFileBrowserPath.split('/').slice(0, -1).join('/') || '/';
    Protocol.listFiles(parent);
}

// Exports
window.showFileBrowser = showFileBrowser;
window.hideFileBrowser = hideFileBrowser;
window.fileBrowserSelect = fileBrowserSelect;
window.fileBrowserGoUp = fileBrowserGoUp;

window.showStatus = showStatus;
window.setupScrollToBottom = setupScrollToBottom;
window.toggleFocusMode = toggleFocusMode;
window.openFileDialog = openFileDialog;

// Right panel tab switching
function switchRightPanelTab(tabName) {
    // Hide all tabs
    document.getElementById('activityTab').classList.remove('active');
    document.getElementById('previewTab').classList.remove('active');
    
    // Remove active class from all buttons
    document.querySelectorAll('.right-panel-tabs .tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    // Show selected tab
    if (tabName === 'activity') {
        document.getElementById('activityTab').classList.add('active');
        document.querySelector('[data-tab="activity"]').classList.add('active');
    } else if (tabName === 'preview') {
        document.getElementById('previewTab').classList.add('active');
        document.querySelector('[data-tab="preview"]').classList.add('active');
    }
    
    Utils.log('Switched to tab:', tabName);
}

window.switchRightPanelTab = switchRightPanelTab;

// CodeEditor exports (will be overridden by inline script but provide fallbacks)
window.compileTypst = window.compileTypst || function() { 
    console.log('[Fallback] compileTypst called');
};
window.saveDocument = window.saveDocument || function() { 
    console.log('[Fallback] saveDocument called');
};
window.setEditorContent = window.setEditorContent || function(content) { 
    console.log('[Fallback] setEditorContent called');
};
window.getEditorContent = window.getEditorContent || function() { 
    return ''; 
};

// Right panel tab switching
function switchRightPanelTab(tabName) {
    // Hide all tabs
    document.getElementById('activityTab').classList.remove('active');
    document.getElementById('previewTab').classList.remove('active');
    
    // Remove active class from all buttons
    document.querySelectorAll('.right-panel-tabs .tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    // Show selected tab
    if (tabName === 'activity') {
        document.getElementById('activityTab').classList.add('active');
        document.querySelector('[data-tab="activity"]').classList.add('active');
    } else if (tabName === 'preview') {
        document.getElementById('previewTab').classList.add('active');
        document.querySelector('[data-tab="preview"]').classList.add('active');
    }
    
    Utils.log('Switched to tab:', tabName);
}

window.switchRightPanelTab = switchRightPanelTab;

// Other exports
window.handleKey = handleKey;
window.autoResize = autoResize;
window.toggleSessionPanel = toggleSessionPanel;
window.toggleSessionPanelUI = toggleSessionPanelUI;
