(() => {
  const ROOT_CLASS = "tvwl-popup";
  const HTML_CLASS = "tvwl-popup-html";
  const FAILURE_ID = "tvwl-popup-failure";
  const WATCHLIST_BUTTON_SELECTOR = 'button[aria-label="Watchlist, details, and news"]';
  const WATCHLIST_ROOT_SELECTOR = '[data-test-id-widget-type="watchlist"], .widgetbar-widget-watchlist';
  const ROOT_RESIZER_SELECTOR = ".js-rootresizer__contents";
  const MIN_INTERNAL_LAYOUT_WIDTH = 900;
  const MIN_READY_WATCHLIST_WIDTH = 180;
  const MIN_READY_LIST_HEIGHT = 100;
  const MIN_VALID_WATCHLIST_WIDTH = 100;
  const MIN_VALID_CROP_LEFT = 40;
  const CDP_FALLBACK_AFTER_JS_ATTEMPTS = 4;
  const CDP_FALLBACK_INTERVAL_MS = 2500;
  const SYMBOL_LIST_SELECTOR = '[data-name="symbol-list-wrap"]';
  const TREE_SELECTOR = '[data-name="tree"]';
  const SYMBOL_ROW_SELECTOR = "[data-symbol-full]";

  if (window.__tvWatchlistPopupActive) {
    if (getReadyWatchlistRoot()) {
      document.documentElement.classList.add(HTML_CLASS);
      document.body?.classList.add(ROOT_CLASS);
      clearFailure();
      if (applyLayout()) {
        notifyCropReady();
      }
    } else if (!window.__tvWatchlistPopupBootstrapping) {
      bootstrap();
    }
    return;
  }

  window.__tvWatchlistPopupActive = true;
  bootstrap();

  async function bootstrap() {
    if (window.__tvWatchlistPopupBootstrapping) {
      return;
    }

    window.__tvWatchlistPopupBootstrapping = true;

    try {
      await waitForBody();
      clearFailure();
      await ensureWatchlistReady(45000);
      document.documentElement.classList.add(HTML_CLASS);
      document.body.classList.add(ROOT_CLASS);
      clearFailure();
      if (applyLayout()) {
        notifyCropReady();
      }
      observeTradingViewRenders();
    } catch (error) {
      console.warn("TradingView watchlist popup could not initialize:", error);
      showFailure(error);
    } finally {
      window.__tvWatchlistPopupBootstrapping = false;
    }
  }

  async function waitForBody() {
    if (document.body) {
      return;
    }

    await new Promise((resolve) => {
      document.addEventListener("DOMContentLoaded", resolve, { once: true });
    });
  }

  async function ensureWatchlistReady(timeoutMs) {
    const startedAt = Date.now();
    let lastClickAt = 0;
    let jsClickAttempts = 0;
    let lastCdpClickAt = 0;

    while (Date.now() - startedAt < timeoutMs) {
      const readyWatchlist = getReadyWatchlistRoot();
      if (readyWatchlist) {
        return readyWatchlist;
      }

      const button = document.querySelector(WATCHLIST_BUTTON_SELECTOR);
      if (button && Date.now() - lastClickAt >= 500) {
        activateWatchlistButton(button);
        jsClickAttempts += 1;
        lastClickAt = Date.now();

        if (
          jsClickAttempts >= CDP_FALLBACK_AFTER_JS_ATTEMPTS &&
          Date.now() - lastCdpClickAt >= CDP_FALLBACK_INTERVAL_MS
        ) {
          lastCdpClickAt = Date.now();
          await requestTrustedWatchlistClick(button);
        }
      }

      await delay(500);
    }

    throw new Error("Timed out waiting for TradingView watchlist rows");
  }

  function observeTradingViewRenders() {
    if (window.__tvWatchlistPopupRenderObserver) {
      return;
    }

    let pendingFrame = 0;
    const scheduleApply = () => {
      if (pendingFrame) {
        return;
      }

      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = 0;
        if (applyLayout()) {
          notifyCropReady();
        }
      });
    };

    window.__tvWatchlistPopupRenderObserver = new MutationObserver(scheduleApply);
    window.__tvWatchlistPopupRenderObserver.observe(document.body, {
      attributes: true,
      childList: true,
      subtree: true
    });

    window.addEventListener("resize", scheduleApply);
  }

  function applyLayout() {
    const watchlist = getReadyWatchlistRoot();
    if (!watchlist) {
      return false;
    }

    document.documentElement.classList.add(HTML_CLASS);
    document.body?.classList.add(ROOT_CLASS);

    const state = getCropState(watchlist);
    if (!state) {
      return false;
    }

    const viewportHeight = `${window.innerHeight}px`;
    const cropHeight = `calc(100vh + ${state.cropTop}px)`;
    const layoutWidth = `${state.watchlistWidth}px`;

    setImportant(document.documentElement, {
      width: "100vw",
      height: "100vh",
      overflow: "hidden",
      minWidth: "0"
    });

    setImportant(document.body, {
      width: "100vw",
      height: "100vh",
      overflow: "hidden",
      minWidth: "0",
      background: "#0f0f0f"
    });

    if (state.rootResizer) {
      setImportant(state.rootResizer, {
        position: "fixed",
        top: `${-state.cropTop}px`,
        left: `${-state.cropLeft}px`,
        width: `${state.internalWidth}px`,
        height: cropHeight,
        minWidth: `${state.internalWidth}px`,
        maxWidth: `${state.internalWidth}px`,
        overflow: "visible",
        transform: "none",
        zIndex: "2147483646"
      });
    }

    if (state.cropRoot && state.cropRoot !== state.rootResizer) {
      setImportant(state.cropRoot, {
        position: "absolute",
        top: "0",
        left: "0",
        width: `${state.internalWidth}px`,
        height: cropHeight,
        minWidth: `${state.internalWidth}px`,
        maxWidth: `${state.internalWidth}px`,
        overflow: "hidden",
        transform: "none"
      });
    }

    applyRightPanelLayout(state, viewportHeight);

    document.querySelectorAll('[data-name="right-toolbar"]').forEach((toolbar) => {
      setImportant(toolbar, {
        display: "none",
        visibility: "hidden",
        pointerEvents: "none"
      });
    });

    document.querySelectorAll(".widgetbar-widget").forEach((widget) => {
      if (widget === watchlist || widget.matches(WATCHLIST_ROOT_SELECTOR)) {
        return;
      }
      setImportant(widget, { display: "none" });
    });

    if (watchlist) {
      setImportant(watchlist, {
        position: "relative",
        top: "0",
        right: "auto",
        bottom: "auto",
        left: "0",
        width: layoutWidth,
        height: viewportHeight,
        minWidth: layoutWidth,
        maxWidth: layoutWidth,
        maxHeight: viewportHeight,
        overflow: "hidden",
        display: "block",
        background: "#0f0f0f"
      });
    }

    watchlist.querySelectorAll(".widgetbar-widgetbody").forEach((element) => {
      setImportant(element, {
        height: "calc(100vh - 48px)",
        width: layoutWidth,
        overflow: "hidden"
      });
    });

    queryInsideWatchlist(watchlist, ['[data-name="symbol-list-wrap"]', '[data-name="tree"]']).forEach((element) => {
      setImportant(element, {
        height: "calc(100vh - 76px)",
        width: layoutWidth,
        overflowX: "hidden",
        overflowY: "auto"
      });
    });

    return true;
  }

  function getCropState(watchlist) {
    if (isValidCropState(window.__tvWatchlistPopupCropState)) {
      return window.__tvWatchlistPopupCropState;
    }

    window.__tvWatchlistPopupCropState = null;

    const rootResizer = document.querySelector(ROOT_RESIZER_SELECTOR);
    const cropRoot = findCropRoot(watchlist) || rootResizer || document.body;
    const rootRect = getRect(rootResizer);
    const cropRootRect = getRect(cropRoot);
    const watchlistRect = getRect(watchlist);
    const rightArea = document.querySelector(".layout__area--right");
    const widgetbarWrap = document.querySelector('[data-name="widgetbar-wrap"]');
    const widgetbarPages = document.querySelector('[data-name="widgetbar-pages-with-tabs"]');
    const rightAreaRect = getRect(rightArea);
    const widgetbarWrapRect = getRect(widgetbarWrap);
    const widgetbarPagesRect = getRect(widgetbarPages);
    const baseRect = cropRootRect || rootRect || { left: 0, top: 0, width: window.innerWidth };
    const metrics = getWatchlistMetrics(watchlist);
    const cropTargetRect = getCropTargetRect(watchlistRect, widgetbarPagesRect, rightAreaRect);
    const viewportWidth = Math.max(1, Math.round(window.innerWidth));
    const viewportHeight = Math.max(1, Math.round(window.innerHeight));
    const watchlistWidth = viewportWidth;
    const widgetbarPagesWidth = viewportWidth;
    const rightAreaWidth = viewportWidth;

    const state = {
      viewportWidth,
      viewportHeight,
      rootResizer,
      cropRoot,
      cropLeft: Math.max(0, Math.round(cropTargetRect.left - baseRect.left)),
      cropTop: Math.max(0, Math.round(cropTargetRect.top - baseRect.top)),
      internalWidth: Math.max(
        MIN_INTERNAL_LAYOUT_WIDTH,
        Math.round(baseRect.width || 0),
        Math.round(rootRect?.width || 0),
        Math.round(cropTargetRect.right - baseRect.left)
      ),
      rightArea,
      rightAreaLeft: Math.max(0, Math.round((rightAreaRect?.left || watchlistRect.left) - baseRect.left)),
      rightAreaTop: Math.max(0, Math.round((rightAreaRect?.top || watchlistRect.top) - baseRect.top)),
      rightAreaWidth,
      widgetbarWrap,
      widgetbarPages,
      widgetbarPagesLeft: Math.round((widgetbarPagesRect?.left || watchlistRect.left) - (rightAreaRect?.left || watchlistRect.left)),
      widgetbarPagesWidth,
      watchlistWidth,
      rowCount: metrics.rowCount,
      listHeight: metrics.listHeight
    };

    if (!isValidCropState(state)) {
      return null;
    }

    window.__tvWatchlistPopupCropState = state;
    return state;
  }

  function getCropTargetRect(watchlistRect, widgetbarPagesRect, rightAreaRect) {
    if (widgetbarPagesRect?.width >= MIN_READY_WATCHLIST_WIDTH && widgetbarPagesRect.left > 0) {
      return widgetbarPagesRect;
    }

    if (watchlistRect?.width >= MIN_READY_WATCHLIST_WIDTH && watchlistRect.left > 0) {
      return watchlistRect;
    }

    if (rightAreaRect?.width >= MIN_READY_WATCHLIST_WIDTH && rightAreaRect.left > 0) {
      return rightAreaRect;
    }

    return watchlistRect;
  }

  function isValidCropState(state) {
    if (!state) {
      return false;
    }

    if (!state.rootResizer) {
      return false;
    }

    const viewportWidth = Math.max(1, Math.round(window.innerWidth));
    const viewportHeight = Math.max(1, Math.round(window.innerHeight));
    if (state.viewportWidth !== viewportWidth || state.viewportHeight !== viewportHeight) {
      return false;
    }

    if (state.watchlistWidth < MIN_VALID_WATCHLIST_WIDTH) {
      return false;
    }

    if (state.watchlistWidth < viewportWidth) {
      return false;
    }

    if (state.cropLeft < MIN_VALID_CROP_LEFT) {
      return false;
    }

    return state.rowCount > 0 || state.listHeight >= MIN_READY_LIST_HEIGHT;
  }

  function applyRightPanelLayout(state, viewportHeight) {
    if (state.rightArea) {
      setImportant(state.rightArea, {
        position: "absolute",
        top: `${state.rightAreaTop}px`,
        right: "auto",
        bottom: "auto",
        left: `${state.rightAreaLeft}px`,
        width: `${state.rightAreaWidth}px`,
        height: viewportHeight,
        minWidth: `${state.rightAreaWidth}px`,
        maxWidth: `${state.rightAreaWidth}px`,
        overflow: "visible",
        display: "block",
        transform: "none"
      });
    }

    if (state.widgetbarWrap) {
      setImportant(state.widgetbarWrap, {
        position: "absolute",
        top: "0",
        right: "auto",
        bottom: "auto",
        left: "0",
        width: `${state.rightAreaWidth}px`,
        height: viewportHeight,
        minWidth: `${state.rightAreaWidth}px`,
        maxWidth: `${state.rightAreaWidth}px`,
        overflow: "visible",
        display: "block",
        transform: "none"
      });
    }

    if (state.widgetbarPages) {
      setImportant(state.widgetbarPages, {
        position: "absolute",
        top: "0",
        right: "auto",
        bottom: "auto",
        left: `${state.widgetbarPagesLeft}px`,
        width: `${state.widgetbarPagesWidth}px`,
        height: viewportHeight,
        minWidth: `${state.widgetbarPagesWidth}px`,
        maxWidth: `${state.widgetbarPagesWidth}px`,
        overflow: "visible",
        display: "block",
        transform: "none"
      });
    }

    [
      ".widgetbar-pagescontent",
      ".widgetbar-page.active"
    ].forEach((selector) => {
      document.querySelectorAll(selector).forEach((element) => {
        setImportant(element, {
          width: `${state.watchlistWidth}px`,
          height: viewportHeight,
          minWidth: `${state.watchlistWidth}px`,
          maxWidth: `${state.watchlistWidth}px`,
          overflow: "hidden",
          display: "block"
        });
      });
    });
  }

  function findCropRoot(watchlist) {
    let node = watchlist?.parentElement;
    while (node && node !== document.body) {
      const className = String(node.className || "");
      const style = node.getAttribute("style") || "";
      if (className.includes("panel-") || style.includes("--chart-page-grid-normal-width")) {
        return node;
      }
      node = node.parentElement;
    }

    return null;
  }

  function getRect(element) {
    if (!element) {
      return null;
    }

    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      width: rect.width,
      height: rect.height
    };
  }

  function getWatchlistRoot() {
    return document.querySelector(WATCHLIST_ROOT_SELECTOR);
  }

  function getReadyWatchlistRoot() {
    return [...document.querySelectorAll(WATCHLIST_ROOT_SELECTOR)]
      .find((watchlist) => isReadyWatchlist(watchlist)) || null;
  }

  function isReadyWatchlist(watchlist) {
    const metrics = getWatchlistMetrics(watchlist);

    if (metrics.width < MIN_READY_WATCHLIST_WIDTH || metrics.height < MIN_READY_LIST_HEIGHT) {
      return false;
    }

    if (metrics.rowCount > 0) {
      return true;
    }

    return metrics.listHeight >= MIN_READY_LIST_HEIGHT;
  }

  function getWatchlistMetrics(watchlist) {
    const watchlistRect = getRect(watchlist) || emptyRect();
    const symbolListRect = getRect(watchlist?.querySelector(SYMBOL_LIST_SELECTOR));
    const treeRect = getRect(watchlist?.querySelector(TREE_SELECTOR));

    return {
      width: watchlistRect.width,
      height: watchlistRect.height,
      rowCount: watchlist ? watchlist.querySelectorAll(SYMBOL_ROW_SELECTOR).length : 0,
      listHeight: Math.max(symbolListRect?.height || 0, treeRect?.height || 0)
    };
  }

  function emptyRect() {
    return {
      left: 0,
      right: 0,
      top: 0,
      width: 0,
      height: 0
    };
  }

  function queryInsideWatchlist(watchlist, selectors) {
    if (!watchlist) {
      return [];
    }

    return selectors.flatMap((selector) => [...watchlist.querySelectorAll(selector)]);
  }

  function setImportant(element, styles) {
    if (!element) {
      return;
    }

    Object.entries(styles).forEach(([property, value]) => {
      element.style.setProperty(property, value, "important");
    });
  }

  function activateWatchlistButton(button) {
    if (!button || button.disabled) {
      return;
    }

    const rect = button.getBoundingClientRect();
    const eventInit = {
      bubbles: true,
      button: 0,
      buttons: 1,
      cancelable: true,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
      composed: true,
      view: window
    };

    button.scrollIntoView({ block: "nearest", inline: "nearest" });
    button.focus({ preventScroll: true });

    dispatchInputEvent(button, "pointerdown", eventInit);
    dispatchInputEvent(button, "mousedown", eventInit);
    dispatchInputEvent(button, "pointerup", eventInit);
    dispatchInputEvent(button, "mouseup", eventInit);
    dispatchInputEvent(button, "click", eventInit);
    button.click();
  }

  function dispatchInputEvent(element, type, eventInit) {
    try {
      const EventConstructor = type.startsWith("pointer") && window.PointerEvent ? PointerEvent : MouseEvent;
      element.dispatchEvent(new EventConstructor(type, eventInit));
    } catch (error) {
      console.debug(`Could not dispatch ${type} on TradingView watchlist button:`, error);
    }
  }

  async function requestTrustedWatchlistClick(button) {
    const rect = button?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return false;
    }

    const message = {
      type: "TVWL_CLICK_WATCHLIST_BUTTON",
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      rect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      }
    };

    try {
      const response = await sendRuntimeMessage(message);
      if (!response?.ok) {
        console.debug("TradingView watchlist CDP click fallback did not run:", response?.error || response);
        return false;
      }

      return true;
    } catch (error) {
      console.debug("Could not request TradingView watchlist CDP click fallback:", error);
      return false;
    }
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => {
      if (!chrome.runtime?.sendMessage) {
        reject(new Error("chrome.runtime messaging is unavailable"));
        return;
      }

      chrome.runtime.sendMessage(message, (response) => {
        const error = chrome.runtime?.lastError;
        if (error) {
          reject(new Error(error.message));
          return;
        }

        resolve(response);
      });
    });
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function showFailure(error) {
    clearFailure();
    document.documentElement.classList.remove(HTML_CLASS);
    document.body?.classList.remove(ROOT_CLASS);

    const message = document.createElement("div");
    message.id = FAILURE_ID;
    message.textContent = "Watchlist could not be opened automatically. Try reloading this window or click the Watchlist icon manually.";
    setImportant(message, {
      position: "fixed",
      right: "12px",
      bottom: "12px",
      zIndex: "2147483647",
      maxWidth: "320px",
      padding: "10px 12px",
      border: "1px solid #3f3f46",
      borderRadius: "6px",
      color: "#f5f5f5",
      background: "#18181b",
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.32)",
      font: "13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
      lineHeight: "1.35"
    });

    message.dataset.error = error?.message || String(error);
    document.body?.append(message);
    watchForManualWatchlistOpen();
  }

  function clearFailure() {
    document.getElementById(FAILURE_ID)?.remove();
  }

  function watchForManualWatchlistOpen() {
    if (window.__tvWatchlistPopupManualObserver) {
      return;
    }

    window.__tvWatchlistPopupManualObserver = new MutationObserver(() => {
      if (!getReadyWatchlistRoot()) {
        return;
      }

      window.__tvWatchlistPopupManualObserver.disconnect();
      window.__tvWatchlistPopupManualObserver = null;
      document.documentElement.classList.add(HTML_CLASS);
      document.body?.classList.add(ROOT_CLASS);
      clearFailure();
      if (applyLayout()) {
        notifyCropReady();
      }
      observeTradingViewRenders();
    });

    window.__tvWatchlistPopupManualObserver.observe(document.documentElement, {
      attributes: true,
      childList: true,
      subtree: true
    });
  }

  function notifyCropReady() {
    if (window.__tvWatchlistPopupCropReadyNotified) {
      return;
    }

    window.__tvWatchlistPopupCropReadyNotified = true;
    try {
      chrome.runtime?.sendMessage({ type: "TVWL_CROP_READY" }, () => {
        void chrome.runtime?.lastError;
      });
    } catch (error) {
      console.debug("Could not notify extension that TradingView watchlist crop is ready:", error);
    }
  }
})();
