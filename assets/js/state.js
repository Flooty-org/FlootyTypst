/**
 * FlootyApp State Management
 * Single source of truth for app state
 */

const AppState = {
    // Connection
    connected: false,
    connectionStatus: 'Disconnected',
    
    // Sessions
    sessions: [],
    currentSession: null,
    currentSessionInfo: null,
    
    // Messages
    messages: [],
    isStreaming: false,
    streamingContent: '',
    streamingSessionId: null,
    
    // Tools
    waitingForTool: false,
    currentTool: null,
    pendingTools: [],
    
    // Models
    availableModels: [],
    currentProvider: 'ollama',
    currentModel: '',
    
    // UI
    sidebarOpen: true,
    settingsOpen: false,
    rightPanelTab: "activity",
    sessionPanelVisible: true,
    
    // Pending messages (sent but not acknowledged)
    pendingMessages: new Map(), // id -> { text, timestamp, acknowledged }
    agentTyping: false,
    
    // Activity log
    activities: [],
    
    // Workspace
    workspacePath: '.',
    workspaceFiles: [],
    
    // Attachments
    attachments: [],
    
    // Theme settings
    themeSettings: {
        opacity: 0.65,
        blur: 20,
        saturation: 130,
        border: 0.1,
        shadow: 0.3,
        radius: 12,
        grain: 0.03,
        background: "gradient"
    },
    
    // Actions
    setConnected(value) {
        this.connected = value;
        this.connectionStatus = value ? 'Connected' : 'Disconnected';
        if (window.UI) UI.updateConnectionUI();
    },
    
    // Computed property getter for isConnected
    get isConnected() {
        return this.connected;
    },
    
    addSession(session) {
        this.sessions.push(session);
        this.currentSession = session.id;
        if (window.renderSessions) renderSessions();
    },
    
    removeSession(sessionId) {
        // Find the index before removing
        const closedIndex = this.sessions.findIndex(s => s.id === sessionId);
        
        this.sessions = this.sessions.filter(s => s.id !== sessionId);
        
        if (this.currentSession === sessionId) {
            // Clear messages since current session was closed
            this.messages = [];
            if (window.renderMessages) renderMessages();
            
            // Switch to adjacent: prefer next (same index), fall back to previous (end)
            if (this.sessions.length === 0) {
                this.currentSession = null;
            } else if (closedIndex < this.sessions.length) {
                // The session that slid into this slot (or same slot)
                this.currentSession = this.sessions[closedIndex].id;
            } else {
                // Was the last session, use the new last one
                this.currentSession = this.sessions[this.sessions.length - 1].id;
            }
        }
        if (window.renderSessions) renderSessions();
    },
    
    setMessages(msgs) {
        this.messages = msgs;
        if (window.renderMessages) renderMessages();
    },
    
    addMessage(msg) {
        this.messages.push(msg);
        if (window.renderMessages) renderMessages();
    },
    
    /** Start editing a message (inline) */
    startEditingMessage(idx) {
        if (idx >= 0 && idx < this.messages.length) {
            this.messages[idx].isEditing = true;
            // Handle both message structures: msg.message?.content (from server) and msg.content (local)
            const content = this.messages[idx].message?.content || this.messages[idx].content || '';
            this.messages[idx].editText = content;
            if (window.renderMessages) renderMessages();
        }
    },
    
    /** Save edited message */
    saveEditingMessage(idx, newContent) {
        if (idx >= 0 && idx < this.messages.length) {
            // Send to server to edit
            if (AppState.currentSession) {
                Protocol.editMessage(AppState.currentSession, idx, newContent);
            }
            this.messages[idx].isEditing = false;
        }
    },
    
    /** Cancel editing */
    cancelEditingMessage(idx) {
        if (idx >= 0 && idx < this.messages.length) {
            this.messages[idx].isEditing = false;
        }
    },
    
    startStreaming(sessionId) {
        this.isStreaming = true;
        this.streamingContent = '';
        this.streamingSessionId = sessionId;
    },
    
    appendStreamChunk(chunk) {
        this.streamingContent += chunk;
        if (window.updateStreamingUI) updateStreamingUI();
    },
    
    stopStreaming() {
        this.isStreaming = false;
        this.streamingContent = '';
        this.streamingSessionId = null;
    },
    
    // Pending messages (optimistic UI)
    addPendingMessage(id, text) {
        this.pendingMessages.set(id, {
            text,
            timestamp: new Date(),
            acknowledged: false
        });
        if (window.renderMessages) renderMessages();
    },
    
    acknowledgeMessage(id) {
        const msg = this.pendingMessages.get(id);
        if (msg) {
            msg.acknowledged = true;
            this.agentTyping = true;
            this.addActivity('Agent is thinking...');
            if (window.renderMessages) renderMessages();
        }
    },
    
    clearPendingMessages() {
        this.pendingMessages.clear();
        this.agentTyping = false;
        if (window.renderMessages) renderMessages();
    },
    
    queueTool(tool) {
        this.pendingTools.push(tool);
        if (!this.waitingForTool) {
            this.waitingForTool = true;
            this.currentTool = tool;
            if (window.showToolModal) showToolModal(tool);
        }
    },
    
    dequeueTool() {
        this.pendingTools.shift();
        if (this.pendingTools.length > 0) {
            this.currentTool = this.pendingTools[0];
            // Show modal for the next tool
            if (window.showToolModal) showToolModal(this.currentTool);
        } else {
            this.currentTool = null;
            this.waitingForTool = false;
            // Hide modal when all tools are done
            if (window.hideToolModal) hideToolModal();
        }
    },
    
    addActivity(description) {
        const now = new Date();
        this.activities.push({
            time: now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' }),
            description
        });
        if (this.activities.length > 100) {
            this.activities = this.activities.slice(-100);
        }
        if (window.renderActivities) renderActivities();
    },
    
    toggleSessionPanel() {
        this.sessionPanelVisible = !this.sessionPanelVisible;
        if (window.toggleSessionPanelUI) toggleSessionPanelUI();
    },
    
    setWorkspace(path, files) {
        this.workspacePath = path;
        this.workspaceFiles = files || [];
        if (window.renderWorkspace) renderWorkspace();
    },
    
    // Attachments
    addAttachment(file) {
        // Prevent duplicates
        if (this.attachments.some(a => a.name === file.name && a.size === file.size)) {
            return false;
        }
        
        const attachment = {
            id: Utils.generateId(),
            name: file.name,
            size: file.size,
            type: file.type,
            file: file,
            isImage: file.type.startsWith('image/')
        };
        
        this.attachments.push(attachment);
        if (window.renderAttachments) renderAttachments();
        return true;
    },
    
    removeAttachment(id) {
        this.attachments = this.attachments.filter(a => a.id !== id);
        if (window.renderAttachments) renderAttachments();
    },
    
    clearAttachments() {
        this.attachments = [];
        if (window.renderAttachments) renderAttachments();
    }
};

// Expose globally
window.AppState = AppState;
