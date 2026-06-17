const POPUP_TABS_KEY = "tvwlPopupTabs";
const DEFAULT_POPUP_WIDTH = 360;
const MIN_POPUP_WIDTH = 240;
const MAX_POPUP_WIDTH = 800;
const DEFAULT_POPUP_HEIGHT = 900;
const MIN_POPUP_HEIGHT = 400;
const MAX_POPUP_HEIGHT = 1400;
const STAGING_WINDOW_WIDTH = 1300;
const TRADINGVIEW_CHART_ENTRY_URL = "https://www.tradingview.com/chart/";
const TRADINGVIEW_URL_RE = /^https:\/\/www\.tradingview\.com(?:\/|$)/;
const DEBUGGER_PROTOCOL_VERSION = "1.3";
const CDP_CLICK_COOLDOWN_MS = 1500;
const lastDebuggerClickAtByTab = new Map();

chrome.action.onClicked.addListener(async (tab) => {
  try {
    const settings = await readSettings();
    const popupWindow = await chrome.windows.create({
      url: TRADINGVIEW_CHART_ENTRY_URL,
      type: "popup",
      focused: true,
      width: STAGING_WINDOW_WIDTH,
      height: settings.popupHeight
    });

    const popupTabId = popupWindow.tabs?.[0]?.id;
    if (!popupTabId || !popupWindow.id) {
      return;
    }

    await rememberPopupTab(popupTabId, {
      windowId: popupWindow.id,
      fixedWidth: settings.popupWidth,
      fixedHeight: settings.popupHeight,
      lockWidth: false
    });
    await injectWhenReady(popupTabId);
  } catch (error) {
    console.error("Failed to open TradingView watchlist popup:", error);
    await showTemporaryBadge("ERR", "#991b1b");
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  void isPopupTab(tabId).then((isKnownPopup) => {
    if (!isKnownPopup || !tab.url || !TRADINGVIEW_URL_RE.test(tab.url)) {
      return undefined;
    }

    if (changeInfo.status === "loading") {
      return preparePopupForReload(tabId);
    }

    if (changeInfo.status === "complete") {
      return injectWhenReady(tabId);
    }

    return undefined;
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void forgetPopupTab(tabId);
});

chrome.windows.onBoundsChanged.addListener((window) => {
  void enforceFixedPopupWidth(window);
});

chrome.windows.onRemoved.addListener((windowId) => {
  void forgetPopupWindow(windowId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "TVWL_CROP_READY") {
    void handleCropReady(sender.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => {
        console.warn("Failed to lock TradingView watchlist popup width:", error);
        sendResponse({ ok: false, error: error?.message || String(error) });
      });

    return true;
  }

  if (message?.type === "TVWL_CLICK_WATCHLIST_BUTTON") {
    void handleWatchlistButtonClick(message, sender.tab)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => {
        console.warn("Failed to click TradingView watchlist button through CDP:", error);
        sendResponse({ ok: false, error: error?.message || String(error) });
      });

    return true;
  }

  return false;
});

async function injectWhenReady(tabId) {
  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["styles.css"]
    });

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
  } catch (error) {
    console.warn("Failed to inject TradingView watchlist popup scripts:", error);
  }
}

async function preparePopupForReload(tabId) {
  const entry = await getPopupTab(tabId);
  if (!entry?.windowId) {
    return;
  }

  await rememberPopupTab(tabId, { ...entry, lockWidth: false });
  await chrome.windows.update(entry.windowId, {
    width: STAGING_WINDOW_WIDTH,
    height: normalizePopupHeight(entry.fixedHeight)
  });
}

async function handleCropReady(tabId) {
  if (!tabId) {
    return;
  }

  const entry = await getPopupTab(tabId);
  if (!entry?.windowId) {
    return;
  }

  const fixedWidth = normalizePopupWidth(entry.fixedWidth);
  await rememberPopupTab(tabId, {
    ...entry,
    fixedWidth,
    lockWidth: true
  });

  await chrome.windows.update(entry.windowId, {
    width: fixedWidth
  });
}

async function handleWatchlistButtonClick(message, senderTab) {
  const tabId = senderTab?.id;
  if (!tabId) {
    throw new Error("Missing sender tab for CDP watchlist click");
  }

  const entry = await getPopupTab(tabId);
  if (!entry?.windowId) {
    throw new Error("Ignoring CDP watchlist click from an unmanaged tab");
  }

  const tab = await chrome.tabs.get(tabId);
  if (!tab.url || !TRADINGVIEW_URL_RE.test(tab.url)) {
    throw new Error("Ignoring CDP watchlist click outside TradingView");
  }

  const point = getClickPoint(message);
  const now = Date.now();
  const lastClickedAt = lastDebuggerClickAtByTab.get(tabId) || 0;
  if (now - lastClickedAt < CDP_CLICK_COOLDOWN_MS) {
    return { skipped: true, reason: "cooldown" };
  }

  lastDebuggerClickAtByTab.set(tabId, now);

  await chrome.windows.update(entry.windowId, { focused: true });
  await chrome.tabs.update(tabId, { active: true });
  await dispatchDebuggerClick(tabId, point);

  return { clicked: true };
}

function getClickPoint(message) {
  const x = Number(message?.x);
  const y = Number(message?.y);

  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) {
    throw new Error("Invalid watchlist button coordinates");
  }

  return { x, y };
}

async function dispatchDebuggerClick(tabId, point) {
  const target = { tabId };
  let attached = false;

  try {
    await debuggerAttach(target);
    attached = true;
    await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: point.x,
      y: point.y,
      button: "none",
      buttons: 0,
      pointerType: "mouse"
    });
    await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: point.x,
      y: point.y,
      button: "left",
      buttons: 1,
      clickCount: 1,
      pointerType: "mouse"
    });
    await debuggerSendCommand(target, "Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: point.x,
      y: point.y,
      button: "left",
      buttons: 0,
      clickCount: 1,
      pointerType: "mouse"
    });
  } finally {
    if (attached) {
      try {
        await debuggerDetach(target);
      } catch (error) {
        console.warn("Failed to detach TradingView watchlist popup debugger:", error);
      }
    }
  }
}

function debuggerAttach(target) {
  return new Promise((resolve, reject) => {
    chrome.debugger.attach(target, DEBUGGER_PROTOCOL_VERSION, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve();
    });
  });
}

function debuggerSendCommand(target, command, params) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand(target, command, params, (result) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve(result);
    });
  });
}

function debuggerDetach(target) {
  return new Promise((resolve, reject) => {
    chrome.debugger.detach(target, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve();
    });
  });
}

async function enforceFixedPopupWidth(window) {
  if (!window?.id || typeof window.width !== "number") {
    return;
  }

  const entry = await getPopupWindow(window.id);
  if (!entry?.lockWidth) {
    return;
  }

  const fixedWidth = normalizePopupWidth(entry.fixedWidth);
  if (Math.abs(window.width - fixedWidth) <= 2) {
    return;
  }

  try {
    await chrome.windows.update(window.id, { width: fixedWidth });
  } catch (error) {
    console.warn("Failed to restore TradingView watchlist popup width:", error);
  }
}

async function rememberPopupTab(tabId, entry) {
  const tabs = await readPopupTabs();
  tabs[String(tabId)] = normalizePopupEntry(entry);
  await chrome.storage.session.set({ [POPUP_TABS_KEY]: tabs });
}

async function forgetPopupTab(tabId) {
  const tabs = await readPopupTabs();
  delete tabs[String(tabId)];
  await chrome.storage.session.set({ [POPUP_TABS_KEY]: tabs });
}

async function forgetPopupWindow(windowId) {
  const tabs = await readPopupTabs();
  Object.entries(tabs).forEach(([tabId, entry]) => {
    if (entry?.windowId === windowId) {
      delete tabs[tabId];
    }
  });
  await chrome.storage.session.set({ [POPUP_TABS_KEY]: tabs });
}

async function isPopupTab(tabId) {
  return Boolean(await getPopupTab(tabId));
}

async function getPopupTab(tabId) {
  const tabs = await readPopupTabs();
  const entry = tabs[String(tabId)];
  return entry ? normalizePopupEntry(entry) : null;
}

async function getPopupWindow(windowId) {
  const tabs = await readPopupTabs();
  const entry = Object.values(tabs).find((value) => value?.windowId === windowId);
  return entry ? normalizePopupEntry(entry) : null;
}

async function readPopupTabs() {
  const stored = await chrome.storage.session.get(POPUP_TABS_KEY);
  return stored[POPUP_TABS_KEY] || {};
}

async function readSettings() {
  const stored = await chrome.storage.local.get({
    popupWidth: DEFAULT_POPUP_WIDTH,
    popupHeight: DEFAULT_POPUP_HEIGHT
  });

  return {
    popupWidth: normalizePopupWidth(stored.popupWidth),
    popupHeight: normalizePopupHeight(stored.popupHeight)
  };
}

function normalizePopupEntry(entry) {
  if (entry === true) {
    return {
      windowId: null,
      fixedWidth: DEFAULT_POPUP_WIDTH,
      fixedHeight: DEFAULT_POPUP_HEIGHT,
      lockWidth: false
    };
  }

  return {
    windowId: typeof entry?.windowId === "number" ? entry.windowId : null,
    fixedWidth: normalizePopupWidth(entry?.fixedWidth),
    fixedHeight: normalizePopupHeight(entry?.fixedHeight),
    lockWidth: Boolean(entry?.lockWidth)
  };
}

function normalizePopupWidth(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return DEFAULT_POPUP_WIDTH;
  }

  return Math.min(MAX_POPUP_WIDTH, Math.max(MIN_POPUP_WIDTH, Math.round(numericValue)));
}

function normalizePopupHeight(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return DEFAULT_POPUP_HEIGHT;
  }

  return Math.min(MAX_POPUP_HEIGHT, Math.max(MIN_POPUP_HEIGHT, Math.round(numericValue)));
}

async function showTemporaryBadge(text, color) {
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
  setTimeout(() => {
    void chrome.action.setBadgeText({ text: "" });
  }, 1600);
}
