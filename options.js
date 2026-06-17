const DEFAULT_POPUP_WIDTH = 360;
const MIN_POPUP_WIDTH = 240;
const MAX_POPUP_WIDTH = 800;
const DEFAULT_POPUP_HEIGHT = 900;
const MIN_POPUP_HEIGHT = 400;
const MAX_POPUP_HEIGHT = 1400;

const widthInput = document.getElementById("popupWidth");
const heightInput = document.getElementById("popupHeight");
const saveButton = document.getElementById("saveButton");
const resetButton = document.getElementById("resetButton");
const statusElement = document.getElementById("status");

init();

async function init() {
  const settings = await chrome.storage.local.get({
    popupWidth: DEFAULT_POPUP_WIDTH,
    popupHeight: DEFAULT_POPUP_HEIGHT
  });
  widthInput.value = normalizeDimension(settings.popupWidth, {
    defaultValue: DEFAULT_POPUP_WIDTH,
    min: MIN_POPUP_WIDTH,
    max: MAX_POPUP_WIDTH
  });
  heightInput.value = normalizeDimension(settings.popupHeight, {
    defaultValue: DEFAULT_POPUP_HEIGHT,
    min: MIN_POPUP_HEIGHT,
    max: MAX_POPUP_HEIGHT
  });

  saveButton.addEventListener("click", saveOptions);
  resetButton.addEventListener("click", resetOptions);
}

async function saveOptions() {
  const popupWidth = normalizeDimension(widthInput.value, {
    defaultValue: DEFAULT_POPUP_WIDTH,
    min: MIN_POPUP_WIDTH,
    max: MAX_POPUP_WIDTH
  });
  const popupHeight = normalizeDimension(heightInput.value, {
    defaultValue: DEFAULT_POPUP_HEIGHT,
    min: MIN_POPUP_HEIGHT,
    max: MAX_POPUP_HEIGHT
  });
  widthInput.value = popupWidth;
  heightInput.value = popupHeight;
  await chrome.storage.local.set({ popupWidth, popupHeight });
  showStatus("Saved.");
}

async function resetOptions() {
  widthInput.value = DEFAULT_POPUP_WIDTH;
  heightInput.value = DEFAULT_POPUP_HEIGHT;
  await chrome.storage.local.set({
    popupWidth: DEFAULT_POPUP_WIDTH,
    popupHeight: DEFAULT_POPUP_HEIGHT
  });
  showStatus("Reset.");
}

function normalizeDimension(value, { defaultValue, min, max }) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return defaultValue;
  }

  return Math.min(max, Math.max(min, Math.round(numericValue)));
}

function showStatus(message) {
  statusElement.textContent = message;
  setTimeout(() => {
    statusElement.textContent = "";
  }, 1800);
}
