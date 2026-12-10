/**
 * FlootyApp Runtime Configuration
 * This file is served dynamically by FlootyApp with the correct host/port
 */

// Runtime config set by FlootyApp before page load
const FLOOTY_RUNTIME_CONFIG = {
    host: "{{HOST}}",
    port: {{PORT}}
};

// Fallback - check parent window or URL params (for iframes)
const urlParams = new URLSearchParams(window.location.search);
const HOST = FLOOTY_RUNTIME_CONFIG.host || urlParams.get('host') || 'localhost';
const PORT = FLOOTY_RUNTIME_CONFIG.port || urlParams.get('port') || '8081';

const CONFIG = {
    WS_URL: `ws://${HOST}:${PORT}`,
    WS_RECONNECT_MAX: 5,
    WS_RECONNECT_DELAY: 2000,
    DEBUG: true,
    SCROLL_BOTTOM_THRESHOLD: 100,
};

window.CONFIG = CONFIG;
window.HOST = HOST;
window.PORT = PORT;

console.log('[Flooty] Runtime config:', CONFIG);
