/**
 * FlootyApp Configuration
 * 
 * WebSocket connects DIRECTLY to FlootyCore, not through NamedPort proxy.
 * NamedPort is only for HTTP serving HTML/JS files.
 */

// Default direct connection to FlootyCore
// NamedPort (flooty-core.localhost:1355) is only for HTTP, NOT WebSocket
const DEFAULT = { host: 'localhost', port: 4001 };

// Override via FLOOTY_CONFIG if provided
const CFG = window.FLOOTY_CONFIG || DEFAULT;

const CONFIG = {
    WS_URL: `ws://${CFG.host}:${CFG.port}`,
    WS_RECONNECT_MAX: 5,
    WS_RECONNECT_DELAY: 2000,
    DEBUG: true,
    SCROLL_BOTTOM_THRESHOLD: 100,
};

window.CONFIG = CONFIG;

console.log('[Flooty] WebSocket direct:', CONFIG.WS_URL);
console.log('[Flooty] NamedPort HTTP: http://flooty-core.localhost:1355');
