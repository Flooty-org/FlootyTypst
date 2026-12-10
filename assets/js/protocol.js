/**
 * Protocol Message Handlers
 * Processes messages from FlootyCore
 */

const Protocol = {
    handlers: {},
    
    /** Register a handler for message type */
    register(type, handler) {
        this.handlers[type] = handler;
    },
    
    /** Dispatch message to appropriate handler */
    handleMessage(msg) {
        const handler = this.handlers[msg.type];
        if (handler) {
            try {
                handler(msg);
            } catch (e) {
                Utils.error(`Error handling ${msg.type}:`, e);
            }
        } else {
            Utils.log('No handler for message type:', msg.type);
        }
    },
    
    /** Send message request with optional attachments */
    sendMessage(content, sessionId, attachments = []) {
        return WSManager.send({
            type: 'send_message',
            content,
            session_id: sessionId,
            attachments,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Send system message (for application context/setup) */
    sendSystemMessage(content, sessionId) {
        return WSManager.send({
            type: 'send_message',
            content,
            session_id: sessionId,
            role: 'system',
            attachments: [],
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Create new session */
    createSession(name, provider, model) {
        return WSManager.send({
            type: 'create_session',
            name,
            provider,
            model,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Switch to session */
    switchSession(sessionId) {
        return WSManager.send({
            type: 'switch_session',
            session_id: sessionId,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Close session */
    closeSession(sessionId) {
        return WSManager.send({
            type: 'close_session',
            session_id: sessionId,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Get messages for session */
    getMessages(sessionId) {
        return WSManager.send({
            type: 'get_messages',
            session_id: sessionId,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Edit a message */
    editMessage(sessionId, messageIndex, newContent) {
        // Convert from 0-based (JavaScript) to 1-based (Julia) indexing
        const juliaIndex = messageIndex + 1;
        return WSManager.send({
            type: 'edit_message',
            session_id: sessionId,
            message_index: juliaIndex,
            new_content: newContent,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Edit a message and regenerate response */
    editAndRegenerate(sessionId, messageIndex, newContent) {
        // Convert from 0-based (JavaScript) to 1-based (Julia) indexing
        const juliaIndex = messageIndex + 1;
        return WSManager.send({
            type: 'edit_and_regenerate',
            session_id: sessionId,
            message_index: juliaIndex,
            new_content: newContent,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Execute or deny tool */
    executeTool(sessionId, toolCallId, toolName, args, execute) {
        return WSManager.send({
            type: 'execute_tool',
            session_id: sessionId,
            tool_call_id: toolCallId,
            tool_name: toolName,
            arguments: args,
            execute,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Request available models */
    listModels(provider) {
        return WSManager.send({
            type: 'list_models',
            provider,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Set model for session */
    setModel(sessionId, model, provider) {
        return WSManager.send({
            type: 'set_model',
            session_id: sessionId,
            model,
            provider,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** Interrupt streaming */
    interrupt() {
        return WSManager.send({
            type: 'interrupt',
            timestamp: new Date().toISOString().replace('Z', '')
        });
    },
    
    /** List files in directory */
    listFiles(path = '') {
        return WSManager.send({
            type: 'list_files',
            path,
            timestamp: new Date().toISOString().replace('Z', '')
        });
    }
};

// Register message handlers

Protocol.register('welcome', (msg) => {
    Utils.log('Server version:', msg.server_version);
    AppState.addActivity('Connected to FlootyCore v' + msg.server_version);
    WSManager.send({ type: 'list_sessions', timestamp: new Date().toISOString().replace('Z', '') });
});

Protocol.register('sessions_list', (msg) => {
    AppState.sessions = msg.sessions || [];
    AppState.currentSession = msg.active_session_id || null;
    if (window.renderSessions) renderSessions();
    
    if (AppState.currentSession) {
        Protocol.getMessages(AppState.currentSession);
    }
});

Protocol.register('session_created', (msg) => {
    AppState.addSession({
        id: msg.session_id,
        name: msg.name,
        provider: msg.provider,
        model: msg.model,
        created_at: msg.created_at,
        message_count: 0
    });
    AppState.addActivity(`Created session: ${msg.name}`);
    // Auto-switch to new session
    Protocol.switchSession(msg.session_id);
});

Protocol.register('messages_list', (msg) => {
    AppState.setMessages(msg.messages || []);
    // Clear pending messages once real messages arrive
    AppState.clearPendingMessages();
});

Protocol.register('stream_chunk', (msg) => {
    if (!AppState.isStreaming) {
        AppState.startStreaming(msg.session_id);
    }
    AppState.appendStreamChunk(msg.content);
});

Protocol.register('stream_complete', (msg) => {
    AppState.stopStreaming();
    if (AppState.currentSession) {
        Protocol.getMessages(AppState.currentSession);
    }
});

Protocol.register('tool_call', (msg) => {
    console.log('[Protocol] Tool call received:', msg);
    // Check if this is a write/edit tool that needs diff view
    if ((msg.tool_name === 'write' || msg.tool_name === 'edit') && msg.arguments?.path) {
        // For write/edit tools, store the tool call and file info
        const toolCall = {
            tool_call_id: msg.tool_call_id,
            tool_name: msg.tool_name,
            arguments: msg.arguments,
            session_id: msg.session_id
        };
        
        // Show diff view modal
        if (typeof window.showDiffView === 'function') {
            window.showDiffView(toolCall);
        } else {
            console.error('[Protocol] showDiffView not available');
            AppState.queueTool(msg);
        }
    } else {
        // Regular tools - use standard queue
        AppState.queueTool(msg);
    }
    AppState.addActivity(`Tool pending: ${msg.tool_name}`);
});

Protocol.register('tool_executed', (msg) => {
    AppState.dequeueTool();
    AppState.addActivity('Tool executed');
    
    // Close diff/tool modal if open (from any client)
    if (typeof hideDiffModal === 'function') {
        hideDiffModal();
    }
    if (typeof hideToolModal === 'function') {
        hideToolModal();
    }
    
    if (AppState.currentSession) {
        Protocol.getMessages(AppState.currentSession);
    }
});

Protocol.register('session_switched', (msg) => {
    AppState.currentSession = msg.session_id;
    renderSessions();
    AppState.addActivity('Switched session');
    Protocol.getMessages(msg.session_id);
});

Protocol.register('session_closed', (msg) => {
    const wasCurrentSession = AppState.currentSession === msg.session_id;
    AppState.removeSession(msg.session_id);
    AppState.addActivity('Session closed');
    // If there was a current session and it's now different, request messages for it
    if (wasCurrentSession && AppState.currentSession) {
        Protocol.getMessages(AppState.currentSession);
    }
});

Protocol.register('message_edited', (msg) => {
    // Update the message in place
    const messages = AppState.messages;
    if (msg.message_index >= 0 && msg.message_index < messages.length) {
        messages[msg.message_index] = {
            ...messages[msg.message_index],
            content: msg.new_content,
            isEditing: false
        };
    }
    if (window.renderMessages) renderMessages();
    AppState.addActivity('Message edited');
});

Protocol.register('message_deleted', (msg) => {
    AppState.messages = AppState.messages.filter((_, i) => i !== msg.message_index);
    if (window.renderMessages) renderMessages();
    AppState.addActivity('Message deleted');
});

Protocol.register('edit_and_regenerate_complete', (msg) => {
    Utils.log('Edit and regenerate complete');
    // Refresh messages after regeneration
    if (msg.session_id) {
        Protocol.getMessages(msg.session_id);
    }
});

Protocol.register('message_ack', (msg) => {
    Utils.log('Message acknowledged by agent');
    // Mark the most recent pending message as acknowledged
    const lastPending = Array.from(AppState.pendingMessages.entries()).pop();
    if (lastPending) {
        const [id, _] = lastPending;
        AppState.acknowledgeMessage(id);
    }
});

Protocol.register('model_set', (msg) => {
    AppState.currentModel = msg.model;
    AppState.addActivity(`Model set to: ${msg.model}`);
    // Update status bar
    const statusBar = document.getElementById('modelDisplay');
    if (statusBar) statusBar.textContent = `${msg.provider || 'ollama'}/${msg.model}`;
});

Protocol.register('models_list', (msg) => {
    AppState.availableModels = msg.models || [];
    renderModelDropdown(AppState.availableModels);
});

Protocol.register('files_list', (msg) => {
    Utils.log('Files list received:', msg.path, msg.files?.length || 0, 'items');
    if (msg.error) {
        Utils.error('Failed to list files:', msg.error);
        showStatus('Error: ' + msg.error, 'error');
    } else {
        // Show file browser modal
        if (typeof window.showFileBrowser === 'function') {
            window.showFileBrowser(msg.files, msg.path);
        } else {
            Utils.log('File browser not available');
        }
    }
});

Protocol.register('error', (msg) => {
    Utils.error('Server error:', msg.message);
    AppState.addActivity(`Error: ${msg.message}`);
});

// Expose globally
window.Protocol = Protocol;
