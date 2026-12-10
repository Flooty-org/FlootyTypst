/**
 * FlootyApp Entry Point
 * Initializes everything
 */

// Load order matters!
// config.js -> utils.js -> state.js -> websocket.js -> protocol.js -> ui.js

document.addEventListener('DOMContentLoaded', () => {
    Utils.log('FlootyApp initializing...');
    
    // Initialize UI element cache
    UI.init();
    
    // Initialize panel visibility
    if (window.toggleSessionPanelUI) toggleSessionPanelUI();
    
    // Connect WebSocket
    WSManager.connect();
    
    // Setup keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        // F2 - toggle session panel
        if (e.key === 'F2') {
            e.preventDefault();
            toggleSessionPanel();
        }
        // Ctrl+Tab - next session
        if (e.ctrlKey && e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            switchTab('next');
        }
        // Ctrl+Shift+Tab - previous session
        if (e.ctrlKey && e.key === 'Tab' && e.shiftKey) {
            e.preventDefault();
            switchTab('prev');
        }
        // Ctrl+T - new session
        if (e.ctrlKey && e.key === 't') {
            e.preventDefault();
            newSession();
        }
        // Ctrl+W - close current session
        if (e.ctrlKey && e.key === 'w') {
            e.preventDefault();
            if (AppState.currentSession) {
                closeSession(AppState.currentSession);
            }
        }
        // Ctrl+Shift+A - attach files
        if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            if (typeof openFileDialog === 'function') {
                openFileDialog();
            }
        }
        // Enter in input
        if (e.key === 'Enter' && !e.shiftKey && document.activeElement === UI.elements.userInput) {
            e.preventDefault();
            sendMessage();
        }
    });
    
    Utils.log('FlootyApp ready');
});

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    WSManager.disconnect();
});

// ═══════════════════════════════════════════════════════════════════════
// Julia -> JS Bridge (CRITICAL - Called by Julia via webui_script)
// ═══════════════════════════════════════════════════════════════════════
window.updateState = function(data) {
    console.log('[Julia -> JS] updateState:', data);
    
    try {
        // Update AppState
        if (data.connected !== undefined) AppState.connected = data.connected;
        if (data.connectionStatus !== undefined) AppState.connectionStatus = data.connectionStatus;
        if (data.sessions !== undefined) AppState.sessions = data.sessions;
        if (data.currentSession !== undefined) AppState.currentSession = data.currentSession;
        if (data.messages !== undefined) AppState.messages = data.messages;
        if (data.isStreaming !== undefined) AppState.isStreaming = data.isStreaming;
        if (data.waitingForTool !== undefined) AppState.waitingForTool = data.waitingForTool;
        if (data.currentTool !== undefined) AppState.currentTool = data.currentTool;
        
        // Re-render UI
        if (window.renderSessions) renderSessions();
        if (window.renderMessages) renderMessages();
        if (window.renderAttachments) renderAttachments(); // Ensure attachments stay visible
        
        // Handle tool modal
        if (AppState.waitingForTool && AppState.currentTool) {
            if (window.showToolModal) showToolModal(AppState.currentTool);
        } else {
            if (window.hideToolModal) hideToolModal();
        }
        
        // Handle PDF Preview (FlootyTypst specific)
        if (data.pdfPreview) {
            const pdf = data.pdfPreview;
            if (pdf.hasPDF && pdf.base64) {
                if (window.displayPDF) displayPDF(pdf.base64);
            } else if (pdf.isCompiling) {
                if (window.setPDFCompiling) setPDFCompiling(true);
            }
            // Update zoom/page if changed
            if (window.pdfState) {
                window.pdfState.currentZoom = pdf.zoom || 1.0;
                window.pdfState.currentPage = pdf.page || 1;
                window.pdfState.totalPages = pdf.totalPages || 1;
                updatePDFToolbar();
            }
        }
        
    } catch (e) {
        console.error('[JS] Error in updateState:', e);
    }
};
