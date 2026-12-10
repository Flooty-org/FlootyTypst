/**
 * Utility Functions
 */

const Utils = {
    /** Escape HTML to prevent XSS */
    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    },
    
    /** Format timestamp */
    formatTime(date) {
        return date.toLocaleTimeString('en-US', { 
            hour12: false, 
            hour: '2-digit', 
            minute: '2-digit' 
        });
    },
    
    /** Simple logging */
    log(...args) {
        if (CONFIG.DEBUG) {
            console.log('[Flooty]', ...args);
        }
    },
    
    /** Error logging */
    error(...args) {
        console.error('[Flooty Error]', ...args);
    },
    
    /** Generate unique ID */
    generateId() {
        return Math.random().toString(36).substr(2, 9);
    },
    
    /** Debounce function */
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    },
    
    /** Check if scrolled to bottom */
    isScrolledToBottom(element, threshold = 100) {
        return element.scrollHeight - element.scrollTop - element.clientHeight < threshold;
    }
};

// Expose globally
window.Utils = Utils;
