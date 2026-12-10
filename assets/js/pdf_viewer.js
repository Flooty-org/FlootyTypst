// PDF Viewer Module for FlootyTypst - renders PDF using PDF.js
// Uses CDN-based PDF.js

const PDFViewerModule = {
  pdfDoc: null,
  currentPage: 1,
  scale: 1.0,
  canvas: null,
  ctx: null,
  isInitialized: false,
  fitMode: "width", // 'width', 'height', or 'manual'
  resizeObserver: null,

  /**
   * Initialize PDF viewer - wait for PDF.js to load
   */
  init() {
    if (this.isInitialized) return Promise.resolve();

    return new Promise((resolve) => {
      const checkPdfJs = () => {
        if (typeof window.pdfjsLib !== "undefined") {
          // Set worker source
          pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.0.379/build/pdf.worker.min.mjs';
          this.isInitialized = true;
          console.log("[PDFViewer] PDF.js loaded and ready");
          resolve();
        } else {
          console.log("[PDFViewer] Waiting for PDF.js...");
          setTimeout(checkPdfJs, 100);
        }
      };
      checkPdfJs();
    });
  },

  /**
   * Load and display a PDF from base64 data
   */
  async loadPdf(base64Data) {
    const startTime = performance.now();

    try {
      await this.init();

      // Convert base64 to Uint8Array
      let bytes;
      if (typeof base64Data === "string") {
        const binaryString = atob(base64Data);
        bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
      } else if (base64Data instanceof Uint8Array) {
        bytes = base64Data;
      } else {
        throw new Error("Invalid PDF data format");
      }

      // Show loading indicator
      this.showLoading();

      // Load PDF document
      const loadingTask = window.pdfjsLib.getDocument({ data: bytes });
      this.pdfDoc = await loadingTask.promise;
      this.currentPage = 1;

      const loadTime = performance.now() - startTime;
      console.log(
        `[PDFViewer] PDF loaded in ${loadTime.toFixed(1)}ms, ${this.pdfDoc.numPages} pages`,
      );

      // Setup canvas and render
      this.setupCanvas();
      this.setupResizeHandler();
      await this.renderPage(1);

      // Update toolbar if exists
      this.updateToolbar();

      return { success: true, pages: this.pdfDoc.numPages };
    } catch (error) {
      console.error("[PDFViewer] Error loading PDF:", error);
      this.showError(error.message);
      return { success: false, error: error.message };
    }
  },

  /**
   * Setup canvas in the preview container
   */
  setupCanvas() {
    const container = document.getElementById("pdfViewer");
    if (!container) {
      console.error("[PDFViewer] pdfViewer container not found");
      return;
    }

    // Show viewer, hide placeholder
    const placeholder = document.getElementById("pdfPlaceholder");
    if (placeholder) placeholder.style.display = 'none';

    // Clear container but preserve any toolbar
    const toolbar = container.querySelector(".pdf-toolbar");
    container.innerHTML = "";
    if (toolbar) container.appendChild(toolbar);

    // Create wrapper for canvas
    const wrapper = document.createElement("div");
    wrapper.className = "pdf-canvas-wrapper";
    wrapper.style.cssText = `
      flex: 1;
      overflow: auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      padding: 20px;
      background: rgba(20, 20, 25, 0.3);
    `;

    // Create canvas
    this.canvas = document.createElement("canvas");
    this.canvas.id = "pdfCanvas";
    this.canvas.style.cssText = `
      max-width: 100%;
      height: auto;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.4);
      background: white;
      border-radius: 4px;
    `;

    this.ctx = this.canvas.getContext("2d");
    wrapper.appendChild(this.canvas);
    container.appendChild(wrapper);

    // Add page navigation if multi-page
    if (this.pdfDoc && this.pdfDoc.numPages > 1) {
      this.addPageControls(wrapper);
    }
  },

  /**
   * Add page navigation controls
   */
  addPageControls(container) {
    const controls = document.createElement("div");
    controls.className = "pdf-page-controls";
    controls.style.cssText = `
      display: flex;
      align-items: center;
      gap: 15px;
      margin-top: 15px;
      padding: 10px 20px;
      background: rgba(0, 0, 0, 0.4);
      border-radius: 8px;
      backdrop-filter: blur(10px);
    `;

    controls.innerHTML = `
      <button onclick="PDFViewerModule.prevPage()" class="pdf-nav-btn" id="pdfPrevBtn" ${this.currentPage <= 1 ? "disabled" : ""}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="15 18 9 12 15 6"></polyline>
        </svg>
      </button>
      <span class="pdf-page-info" style="color: rgba(255,255,255,0.9); font-size: 13px;">
        Page <span id="pdfCurrentPage">${this.currentPage}</span> of <span id="pdfTotalPages">${this.pdfDoc.numPages}</span>
      </span>
      <button onclick="PDFViewerModule.nextPage()" class="pdf-nav-btn" id="pdfNextBtn" ${this.currentPage >= this.pdfDoc.numPages ? "disabled" : ""}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="9 18 15 12 9 6"></polyline>
        </svg>
      </button>
    `;

    container.appendChild(controls);
  },

  /**
   * Render a specific page
   */
  async renderPage(pageNum) {
    if (!this.pdfDoc || !this.canvas) return;

    try {
      const page = await this.pdfDoc.getPage(pageNum);

      // Calculate scale based on fit mode or manual zoom
      const containerWidth = this.canvas.parentElement?.clientWidth || 800;
      const viewport = page.getViewport({ scale: 1 });

      let scale;
      const padding = 40;

      if (this.fitMode === "width") {
        // Fit to width with padding
        scale = (containerWidth - padding) / viewport.width;
      } else if (this.fitMode === "height") {
        // Fit to height with padding
        const containerHeight = this.canvas.parentElement?.clientHeight || 600;
        scale = (containerHeight - padding) / viewport.height;
      } else {
        // Manual mode: use zoom scale, but cap at container size if larger
        const widthScale = (containerWidth - padding) / viewport.width;
        scale = Math.min(this.scale, widthScale);
      }

      const scaledViewport = page.getViewport({ scale: scale });

      this.canvas.height = scaledViewport.height;
      this.canvas.width = scaledViewport.width;

      const renderContext = {
        canvasContext: this.ctx,
        viewport: scaledViewport,
      };

      await page.render(renderContext).promise;
      console.log(
        `[PDFViewer] Rendered page ${pageNum} at scale ${scale.toFixed(2)}`,
      );

      // Store current scale for manual mode
      if (this.fitMode === "manual") {
        this.scale = scale;
      }

      // Update page info and zoom display
      const pageInfo = document.getElementById("pdfCurrentPage");
      if (pageInfo) pageInfo.textContent = pageNum;
      
      const totalPages = document.getElementById("pdfTotalPages");
      if (totalPages) totalPages.textContent = this.pdfDoc.numPages;

      // Update button states
      this.updateNavButtons();
      
      // Update zoom display
      this.updateZoomDisplay();
    } catch (error) {
      console.error("[PDFViewer] Error rendering page:", error);
    }
  },

  /**
   * Setup window resize handler for responsive scaling
   */
  setupResizeHandler() {
    // Remove existing observer if any
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }

    // Use ResizeObserver to watch container size changes
    const container = document.getElementById("pdfViewer");
    if (container && typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver((entries) => {
        // Debounce resize events
        clearTimeout(this.resizeTimeout);
        this.resizeTimeout = setTimeout(() => {
          if (this.fitMode !== "manual" && this.pdfDoc) {
            this.renderPage(this.currentPage);
          }
        }, 100);
      });
      this.resizeObserver.observe(container);
    } else {
      // Fallback to window resize
      window.addEventListener("resize", () => {
        clearTimeout(this.resizeTimeout);
        this.resizeTimeout = setTimeout(() => {
          if (this.fitMode !== "manual" && this.pdfDoc) {
            this.renderPage(this.currentPage);
          }
        }, 100);
      });
    }
  },

  /**
   * Fit PDF to container width
   */
  fitToWidth() {
    this.fitMode = "width";
    if (this.pdfDoc) {
      this.renderPage(this.currentPage);
    }
    console.log("[PDFViewer] Fit mode: width");
  },

  /**
   * Fit PDF to container height
   */
  fitToHeight() {
    this.fitMode = "height";
    if (this.pdfDoc) {
      this.renderPage(this.currentPage);
    }
    console.log("[PDFViewer] Fit mode: height");
  },

  /**
   * Zoom in (switches to manual mode)
   */
  zoomIn() {
    this.fitMode = "manual";
    this.scale = Math.min(this.scale * 1.2, 3.0);
    this.renderPage(this.currentPage);
  },

  /**
   * Zoom out (switches to manual mode)
   */
  zoomOut() {
    this.fitMode = "manual";
    this.scale = Math.max(this.scale / 1.2, 0.5);
    this.renderPage(this.currentPage);
  },

  /**
   * Set specific scale (switches to manual mode)
   */
  setScale(newScale) {
    this.fitMode = "manual";
    this.scale = Math.max(0.5, Math.min(3.0, newScale));
    this.renderPage(this.currentPage);
  },

  /**
   * Reset zoom to 100% (switches to manual mode)
   */
  resetZoom() {
    this.fitMode = "manual";
    this.scale = 1.0;
    this.renderPage(this.currentPage);
    console.log("[PDFViewer] Zoom reset to 100%");
  },

  /**
   * Update zoom level display in toolbar
   */
  updateZoomDisplay() {
    const zoomDisplay = document.getElementById("pdfZoomLevel");
    if (zoomDisplay) {
      if (this.fitMode === "width") {
        zoomDisplay.textContent = "Fit W";
      } else if (this.fitMode === "height") {
        zoomDisplay.textContent = "Fit H";
      } else {
        zoomDisplay.textContent = Math.round(this.scale * 100) + "%";
      }
    }
  },

  /**
   * Update navigation button states
   */
  updateNavButtons() {
    const prevBtn = document.getElementById("pdfPrevBtn");
    const nextBtn = document.getElementById("pdfNextBtn");
    
    if (prevBtn) {
      prevBtn.disabled = this.currentPage <= 1;
      prevBtn.style.opacity = this.currentPage <= 1 ? "0.3" : "1";
      prevBtn.style.cursor = this.currentPage <= 1 ? "not-allowed" : "pointer";
    }
    
    if (nextBtn) {
      nextBtn.disabled = this.currentPage >= this.pdfDoc.numPages;
      nextBtn.style.opacity = this.currentPage >= this.pdfDoc.numPages ? "0.3" : "1";
      nextBtn.style.cursor = this.currentPage >= this.pdfDoc.numPages ? "not-allowed" : "pointer";
    }
  },

  /**
   * Page navigation
   */
  nextPage() {
    if (this.pdfDoc && this.currentPage < this.pdfDoc.numPages) {
      this.currentPage++;
      this.renderPage(this.currentPage);
    }
  },

  prevPage() {
    if (this.pdfDoc && this.currentPage > 1) {
      this.currentPage--;
      this.renderPage(this.currentPage);
    }
  },

  /**
   * Show loading indicator
   */
  showLoading() {
    const container = document.getElementById("pdfViewer");
    if (!container) return;

    container.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: rgba(255,255,255,0.7);">
        <svg viewBox="0 0 24 24" width="48" height="48" style="animation: spin 1s linear infinite;">
          <style>
            @keyframes spin {
              from { transform: rotate(0deg); }
              to { transform: rotate(360deg); }
            }
          </style>
          <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"
                  stroke-dasharray="31.42 31.42" style="transform-origin: center;">
            <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/>
          </circle>
        </svg>
        <p style="margin-top: 16px;">Loading PDF...</p>
      </div>
    `;
  },

  /**
   * Show error message
   */
  showError(message) {
    const container = document.getElementById("pdfViewer");
    if (!container) return;

    container.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; text-align: center; padding: 20px;">
        <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom: 16px; color: #ef4444;">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
        <h3 style="margin: 0 0 8px 0; color: rgba(255,255,255,0.9);">PDF Error</h3>
        <p style="margin: 0; color: rgba(255,255,255,0.6); font-size: 13px;">${message}</p>
      </div>
    `;
  },

  /**
   * Update toolbar with zoom/page info if exists
   */
  updateToolbar() {
    this.updateZoomDisplay();
  },

  /**
   * Reset viewer
   */
  reset() {
    this.pdfDoc = null;
    this.currentPage = 1;
    this.scale = 1.0;
    const container = document.getElementById("pdfViewer");
    const placeholder = document.getElementById("pdfPlaceholder");
    
    if (container) {
      container.innerHTML = '';
    }
    
    if (placeholder) {
      placeholder.style.display = 'flex';
    }
  },
};

// Expose globally
window.PDFViewerModule = PDFViewerModule;
