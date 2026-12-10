/**
 * WebSocket Connection Management
 * Handles connection, reconnection, and message sending
 */

const WSManager = {
    ws: null,
    reconnectAttempts: 0,
    reconnectTimer: null,
    
    connect() {
        Utils.log('Connecting to', CONFIG.WS_URL);
        
        try {
            this.ws = new WebSocket(CONFIG.WS_URL);
            
            this.ws.onopen = () => {
                Utils.log('Connected');
                this.reconnectAttempts = 0;
                AppState.setConnected(true);
                
                // Send identify
                this.send({
                    type: 'identify',
                    client_type: 'flootyapp',
                    version: '0.1.0',
                    timestamp: new Date().toISOString().replace('Z', '')
                });
            };
            
            this.ws.onmessage = (event) => {
                console.log("[WS] RAW:", event.data?.substring(0, 200));
                try {
                    const msg = JSON.parse(event.data);
                    console.log("[WS] Parsed:", msg.type);
                    Utils.log('Received:', msg.type);
                    if (window.Protocol) Protocol.handleMessage(msg);
                } catch (e) {
                    Utils.error('Failed to parse message:', e);
                }
            };
            
            this.ws.onclose = () => {
                Utils.log('Disconnected');
                AppState.setConnected(false);
                this.scheduleReconnect();
            };
            
            this.ws.onerror = (err) => {
                Utils.error('WebSocket error:', err);
            };
            
        } catch (e) {
            Utils.error('Failed to connect:', e);
            this.scheduleReconnect();
        }
    },
    
    disconnect() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        this.reconnectAttempts = CONFIG.WS_RECONNECT_MAX;  // Prevent reconnect
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
    },
    
    scheduleReconnect() {
        if (this.reconnectAttempts >= CONFIG.WS_RECONNECT_MAX) {
            Utils.error('Max reconnection attempts reached');
            return;
        }
        
        this.reconnectAttempts++;
        Utils.log(`Reconnecting in ${CONFIG.WS_RECONNECT_DELAY}ms (attempt ${this.reconnectAttempts})`);
        
        this.reconnectTimer = setTimeout(() => {
            this.connect();
        }, CONFIG.WS_RECONNECT_DELAY);
    },
    
    send(msg) {
        if (this.ws?.readyState === WebSocket.OPEN) {
            Utils.log('Sending:', msg.type);
            this.ws.send(JSON.stringify(msg));
            return true;
        }
        Utils.error('Cannot send, not connected');
        return false;
    },
    
    isConnected() {
        return this.ws?.readyState === WebSocket.OPEN;
    }
};

// Expose globally
window.WSManager = WSManager;
