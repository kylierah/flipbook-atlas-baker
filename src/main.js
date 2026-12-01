import { calculateAtlasLayout } from "./core/gridMath.js";
import { applyLumaToAlpha, applyEdgePadding } from "./core/pixelProcessors.js";
import {
  extractFramesFromVideo,
  detectActiveVideoRange,
  loadImageSequence,
} from "./core/videoExtractor.js";
import { SubUVPlayer } from "./preview/subuvPlayer.js";

// Mode Tabs & Panels
const tabStandard = document.getElementById("tab-standard");
const tabPacker = document.getElementById("tab-packer");
const panelStandardSource = document.getElementById("panel-standard-source");
const panelPackerSource = document.getElementById("panel-packer-source");
const panelLumaSection = document.getElementById("panel-luma-section");

const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("file-input");
const sourceInfo = document.getElementById("source-info");
const diagnosticsBar = document.getElementById("diagnostics-bar");
const gridMathBadge = document.getElementById("grid-math-badge");

const btnAutoTrim = document.getElementById("btn-auto-trim");
const trimStartEl = document.getElementById("trim-start");
const trimEndEl = document.getElementById("trim-end");

const canvasSizeEl = document.getElementById("canvas-size");
const paddingEl = document.getElementById("padding");
const colsEl = document.getElementById("cols");
const rowsEl = document.getElementById("rows");
const edgeDilateEl = document.getElementById("edge-dilate");

const enableLumaEl = document.getElementById("enable-luma");
const thresholdEl = document.getElementById("luma-threshold");
const softnessEl = document.getElementById("luma-softness");
const valThreshold = document.getElementById("val-threshold");
const valSoftness = document.getElementById("val-softness");

const channelViewEl = document.getElementById("channel-view");
const showGridOverlayEl = document.getElementById("show-grid-overlay");
const btnBake = document.getElementById("btn-bake");
const btnDownload = document.getElementById("btn-download");
const btnExportJson = document.getElementById("btn-export-json");

// Display & Raw RGBA Offscreen Canvases
const atlasCanvas = document.getElementById("atlas-canvas");
const overlayCanvas = document.getElementById("overlay-canvas");
const atlasCtx = atlasCanvas.getContext("2d", { willReadFrequently: true });
const overlayCtx = overlayCanvas.getContext("2d");

const rawAtlasCanvas = document.createElement("canvas");
const rawAtlasCtx = rawAtlasCanvas.getContext("2d", { willReadFrequently: true });

const subuvCanvas = document.getElementById("subuv-canvas");
const previewStage = document.getElementById("preview-stage");
const btnPlayPause = document.getElementById("btn-play-pause");
const previewFpsEl = document.getElementById("preview-fps");
const previewBgEl = document.getElementById("preview-bg");

const player = new SubUVPlayer(subuvCanvas);

let currentMode = "standard"; // "standard" | "packer"
let loadedSourceFiles = null;
let cachedFrames = [];
let lastBakedFrameCount = 0;

// Channel Packer 상태
const packSources = { r: null, g: null, b: null, a: null };
const packFrames = { r: [], g: [], b: [], a: [] };

function switchMode(mode) {
  currentMode = mode;
  if (mode === "standard") {
    tabStandard.className = "btn primary";
    tabPacker.className = "btn secondary";
    panelStandardSource.style.display = "block";
    panelPackerSource.style.display = "none";
    panelLumaSection.style.display = "block";
    renderAtlasFromCache();
  } else {
    tabStandard.className = "btn secondary";
    tabPacker.className = "btn primary";
    panelStandardSource.style.display = "none";
    panelPackerSource.style.display = "block";
    panelLumaSection.style.display = "none";
    renderPackedAtlasFromCache();
  }
}

tabStandard.addEventListener("click", () => switchMode("standard"));
tabPacker.addEventListener("click", () => switchMode("packer"));

function getLayout() {
  return calculateAtlasLayout({
    canvasSize: Number(canvasSizeEl.value),
    cols: Math.max(1, Number(colsEl.value)),
    rows: Math.max(1, Number(rowsEl.value)),
    padding: Math.max(0, Number(paddingEl.value)),
  });
}

function updateGridBadgeAndOverlay() {
  const layout = getLayout();
  const vramMB = ((layout.canvasSize * layout.canvasSize * 4) / (1024 * 1024)).toFixed(2);

  gridMathBadge.textContent = `Cell: ${layout.cellWidth}×${layout.cellHeight}px | Frame: ${layout.frameWidth}×${layout.frameHeight}px | Raw RGBA: ${vramMB} MB`;

  overlayCanvas.width = layout.canvasSize;
  overlayCanvas.height = layout.canvasSize;
  overlayCtx.clearRect(0, 0, layout.canvasSize, layout.canvasSize);

  if (!showGridOverlayEl.checked) return;

  for (let r = 0; r < layout.rows; r++) {
    for (let c = 0; c < layout.cols; c++) {
      const cellX = c * layout.cellWidth;
      const cellY = r * layout.cellHeight;

      overlayCtx.strokeStyle = "rgba(59, 130, 246, 0.45)";
      overlayCtx.lineWidth = 1;
      overlayCtx.strokeRect(cellX + 0.5, cellY + 0.5, layout.cellWidth - 1, layout.cellHeight - 1);

      if (layout.padding > 0) {
        overlayCtx.strokeStyle = "rgba(16, 185, 129, 0.55)";
        overlayCtx.strokeRect(
          cellX + layout.padding + 0.5,
          cellY + layout.padding + 0.5,
          layout.frameWidth - 1,
          layout.frameHeight - 1
        );
      }
    }
  }
}

// 화면 표시용 캔버스에 선택된 채널 모드(RGBA, RGB, Alpha, R, G, B)만 렌더링
function updateDisplayChannelView() {
  const size = rawAtlasCanvas.width;
  if (!size) return;

  atlasCanvas.width = size;
  atlasCanvas.height = size;

  const mode = channelViewEl.value;
  if (mode === "rgba") {
    atlasCtx.clearRect(0, 0, size, size);
    atlasCtx.drawImage(rawAtlasCanvas, 0, 0);
    return;
  }

  const srcData = rawAtlasCtx.getImageData(0, 0, size, size);
  const dstData = atlasCtx.createImageData(size, size);
  const s = srcData.data;
  const d = dstData.data;

  for (let i = 0; i < s.length; i += 4) {
    if (mode === "rgb") {
      d[i] = s[i];
      d[i + 1] = s[i + 1];
      d[i + 2] = s[i + 2];
      d[i + 3] = 255;
    } else if (mode === "alpha") {
      const a = s[i + 3];
      d[i] = a;
      d[i + 1] = a;
      d[i + 2] = a;
      d[i + 3] = 255;
    } else if (mode === "r") {
      const r = s[i];
      d[i] = r;
      d[i + 1] = r;
      d[i + 2] = r;
      d[i + 3] = 255;
    } else if (mode === "g") {
      const g = s[i + 1];
      d[i] = g;
      d[i + 1] = g;
      d[i + 2] = g;
      d[i + 3] = 255;
    } else if (mode === "b") {
      const b = s[i + 2];
      d[i] = b;
      d[i + 1] = b;
      d[i + 2] = b;
      d[i + 3] = 255;
    }
  }

  atlasCtx.putImageData(dstData, 0, 0);
}

// ==========================================
// MODE A: Standard RGBA Baker
// ==========================================
async function extractSourceFrames() {
  if (!loadedSourceFiles || loadedSourceFiles.length === 0) return;

  const layout = getLayout();
  const totalSlots = layout.cols * layout.rows;

  btnBake.disabled = true;
  diagnosticsBar.textContent = "Extracting frames from source...";

  cachedFrames.forEach((bmp) => {
    if (bmp && typeof bmp.close === "function") bmp.close();
  });
  cachedFrames = [];

  if (loadedSourceFiles[0].type.startsWith("video/")) {
    const trimStart = Number(trimStartEl.value) / 100;
    const trimEnd = Number(trimEndEl.value) / 100;
    cachedFrames = await extractFramesFromVideo(loadedSourceFiles[0], totalSlots, {
      trimStart,
      trimEnd,
    });
  } else {
    cachedFrames = await loadImageSequence(loadedSourceFiles);
  }

  renderAtlasFromCache();
}

function renderAtlasFromCache() {
  if (!cachedFrames || cachedFrames.length === 0) return;

  const layout = getLayout();
  const totalSlots = layout.cols * layout.rows;

  rawAtlasCanvas.width = layout.canvasSize;
  rawAtlasCanvas.height = layout.canvasSize;
  rawAtlasCtx.clearRect(0, 0, layout.canvasSize, layout.canvasSize);

  const frameBuffer = document.createElement("canvas");
  frameBuffer.width = layout.frameWidth;
  frameBuffer.height = layout.frameHeight;
  const fbCtx = frameBuffer.getContext("2d", { willReadFrequently: true });

  const useLuma = enableLumaEl.checked;
  const threshold = Number(thresholdEl.value);
  const softness = Number(softnessEl.value);
  const useDilate = edgeDilateEl.checked;

  const count = Math.min(cachedFrames.length, totalSlots);
  lastBakedFrameCount = count;

  for (let i = 0; i < count; i++) {
    const src = cachedFrames[i];
    if (!src || src.width === 0) continue;

    const col = i % layout.cols;
    const row = Math.floor(i / layout.cols);

    const destX = col * layout.cellWidth + layout.padding;
    const destY = row * layout.cellHeight + layout.padding;

    fbCtx.clearRect(0, 0, layout.frameWidth, layout.frameHeight);

    const cropSize = Math.min(src.width, src.height);
    const cropX = Math.floor((src.width - cropSize) / 2);
    const cropY = Math.floor((src.height - cropSize) / 2);

    fbCtx.drawImage(
      src,
      cropX, cropY, cropSize, cropSize,
      0, 0, layout.frameWidth, layout.frameHeight
    );

    if (useLuma) {
      const imgData = fbCtx.getImageData(0, 0, layout.frameWidth, layout.frameHeight);
      applyLumaToAlpha(imgData, { threshold, softness, unpremultiply: true });
      fbCtx.putImageData(imgData, 0, 0);
    }

    rawAtlasCtx.drawImage(frameBuffer, destX, destY);

    if (useDilate && layout.padding > 0) {
      applyEdgePadding(rawAtlasCtx, destX, destY, layout.frameWidth, layout.frameHeight, layout.padding);
    }
  }

  updateDisplayChannelView();
  player.uploadAtlas(rawAtlasCanvas, layout, count);

  updateGridBadgeAndOverlay();
  btnBake.disabled = false;
  btnDownload.disabled = false;
  btnExportJson.disabled = false;
  diagnosticsBar.textContent = `Live Baked ${count}/${totalSlots} frames (${layout.canvasSize}×${layout.canvasSize} POT).`;
}

// ==========================================
// MODE B: 4-Channel (R/G/B/A) Packer
// ==========================================
async function extractChannelFrames(ch) {
  const files = packSources[ch];
  packFrames[ch].forEach((bmp) => {
    if (bmp && typeof bmp.close === "function") bmp.close();
  });
  packFrames[ch] = [];

  if (!files || files.length === 0) return;

  const layout = getLayout();
  const totalSlots = layout.cols * layout.rows;

  if (files[0].type.startsWith("video/")) {
    packFrames[ch] = await extractFramesFromVideo(files[0], totalSlots, { trimStart: 0, trimEnd: 1 });
  } else {
    packFrames[ch] = await loadImageSequence(files);
  }
}

async function extractAllPackerChannels() {
  btnBake.disabled = true;
  diagnosticsBar.textContent = "Extracting channel packer frames...";
  await Promise.all(["r", "g", "b", "a"].map((ch) => extractChannelFrames(ch)));
  renderPackedAtlasFromCache();
}

function renderPackedAtlasFromCache() {
  const maxFrames = Math.max(
    packFrames.r.length,
    packFrames.g.length,
    packFrames.b.length,
    packFrames.a.length
  );
  if (maxFrames === 0) return;

  const layout = getLayout();
  const totalSlots = layout.cols * layout.rows;
  const count = Math.min(maxFrames, totalSlots);
  lastBakedFrameCount = count;

  rawAtlasCanvas.width = layout.canvasSize;
  rawAtlasCanvas.height = layout.canvasSize;
  rawAtlasCtx.clearRect(0, 0, layout.canvasSize, layout.canvasSize);

  const w = layout.frameWidth;
  const h = layout.frameHeight;

  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = w;
  tempCanvas.height = h;
  const tempCtx = tempCanvas.getContext("2d", { willReadFrequently: true });

  const useDilate = edgeDilateEl.checked;
  const hasAlphaSource = packFrames.a.length > 0;

  function sampleChannelLuma(bmp) {
    if (!bmp || bmp.width === 0) return null;
    tempCtx.clearRect(0, 0, w, h);
    const cropSize = Math.min(bmp.width, bmp.height);
    const cropX = Math.floor((bmp.width - cropSize) / 2);
    const cropY = Math.floor((bmp.height - cropSize) / 2);
    tempCtx.drawImage(bmp, cropX, cropY, cropSize, cropSize, 0, 0, w, h);
    return tempCtx.getImageData(0, 0, w, h).data;
  }

  for (let i = 0; i < count; i++) {
    const rData = sampleChannelLuma(packFrames.r[i]);
    const gData = sampleChannelLuma(packFrames.g[i]);
    const bData = sampleChannelLuma(packFrames.b[i]);
    const aData = sampleChannelLuma(packFrames.a[i]);

    const outImg = tempCtx.createImageData(w, h);
    const out = outImg.data;

    for (let p = 0; p < out.length; p += 4) {
      out[p] = rData ? Math.round(rData[p] * 0.299 + rData[p + 1] * 0.587 + rData[p + 2] * 0.114) : 0;
      out[p + 1] = gData ? Math.round(gData[p] * 0.299 + gData[p + 1] * 0.587 + gData[p + 2] * 0.114) : 0;
      out[p + 2] = bData ? Math.round(bData[p] * 0.299 + bData[p + 1] * 0.587 + bData[p + 2] * 0.114) : 0;
      out[p + 3] = hasAlphaSource
        ? aData
          ? Math.round(aData[p] * 0.299 + aData[p + 1] * 0.587 + aData[p + 2] * 0.114)
          : 0
        : 255;
    }

    tempCtx.putImageData(outImg, 0, 0);

    const col = i % layout.cols;
    const row = Math.floor(i / layout.cols);
    const destX = col * layout.cellWidth + layout.padding;
    const destY = row * layout.cellHeight + layout.padding;

    rawAtlasCtx.drawImage(tempCanvas, destX, destY);

    if (useDilate && layout.padding > 0) {
      applyEdgePadding(rawAtlasCtx, destX, destY, w, h, layout.padding);
    }
  }

  updateDisplayChannelView();
  player.uploadAtlas(rawAtlasCanvas, layout, count);

  updateGridBadgeAndOverlay();
  btnBake.disabled = false;
  btnDownload.disabled = false;
  btnExportJson.disabled = false;
  diagnosticsBar.textContent = `Channel Packed ${count}/${totalSlots} frames (${layout.canvasSize}×${layout.canvasSize} POT).`;
}

// ==========================================
// Event Listeners (Standard & Packer)
// ==========================================
dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
});
fileInput.addEventListener("change", (e) => {
  if (e.target.files.length) handleFiles(e.target.files);
});

function handleFiles(files) {
  loadedSourceFiles = files;
  const isVideo = files[0].type.startsWith("video/");
  sourceInfo.textContent =
    files.length === 1 ? `Loaded: ${files[0].name}` : `Loaded sequence: ${files.length} images`;

  trimStartEl.value = 0;
  trimEndEl.value = 100;
  btnAutoTrim.disabled = !isVideo;

  extractSourceFrames();
}

// Packer 4-Slot Drag & Click Setup
document.querySelectorAll(".pack-slot").forEach((slot) => {
  const ch = slot.dataset.ch;
  const input = document.getElementById(`pack-input-${ch}`);
  const info = document.getElementById(`pack-info-${ch}`);

  slot.addEventListener("click", (e) => {
    if (e.target.classList.contains("btn-clear-ch")) return;
    input.click();
  });

  slot.addEventListener("dragover", (e) => {
    e.preventDefault();
    slot.style.opacity = "0.8";
  });

  slot.addEventListener("dragleave", () => {
    slot.style.opacity = "1";
  });

  slot.addEventListener("drop", async (e) => {
    e.preventDefault();
    slot.style.opacity = "1";
    if (e.dataTransfer.files.length) {
      packSources[ch] = e.dataTransfer.files;
      info.textContent =
        e.dataTransfer.files.length === 1
          ? e.dataTransfer.files[0].name
          : `${e.dataTransfer.files.length} images`;
      await extractChannelFrames(ch);
      renderPackedAtlasFromCache();
    }
  });

  input.addEventListener("change", async (e) => {
    if (e.target.files.length) {
      packSources[ch] = e.target.files;
      info.textContent =
        e.target.files.length === 1 ? e.target.files[0].name : `${e.target.files.length} images`;
      await extractChannelFrames(ch);
      renderPackedAtlasFromCache();
    }
  });
});

document.querySelectorAll(".btn-clear-ch").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const ch = btn.dataset.ch;
    packSources[ch] = null;
    packFrames[ch].forEach((bmp) => {
      if (bmp && typeof bmp.close === "function") bmp.close();
    });
    packFrames[ch] = [];
    document.getElementById(`pack-info-${ch}`).textContent =
      ch === "a" ? "Empty (Defaults to 1.0 Opaque)" : "Drop or click to assign";
    renderPackedAtlasFromCache();
  });
});

// Auto-Trim
btnAutoTrim.addEventListener("click", async () => {
  if (!loadedSourceFiles || !loadedSourceFiles[0].type.startsWith("video/")) return;

  btnAutoTrim.disabled = true;
  btnAutoTrim.textContent = "Scanning Active Frames...";
  diagnosticsBar.textContent = "Scanning video luminance to trim empty frames...";

  const range = await detectActiveVideoRange(loadedSourceFiles[0], { lumaCutoff: 35 });
  trimStartEl.value = range.trimStart;
  trimEndEl.value = range.trimEnd;

  btnAutoTrim.textContent = "Auto-Trim Empty Frames";
  btnAutoTrim.disabled = false;

  await extractSourceFrames();
  diagnosticsBar.textContent = `Auto-Trimmed to active range [${range.trimStart}% – ${range.trimEnd}%].`;
});

[trimStartEl, trimEndEl].forEach((el) => {
  el.addEventListener("change", () => {
    const s = Math.max(0, Math.min(95, Number(trimStartEl.value)));
    const e = Math.max(s + 5, Math.min(100, Number(trimEndEl.value)));
    trimStartEl.value = s;
    trimEndEl.value = e;
    extractSourceFrames();
  });
});

thresholdEl.addEventListener("input", () => {
  valThreshold.textContent = thresholdEl.value;
  if (currentMode === "standard") renderAtlasFromCache();
});

softnessEl.addEventListener("input", () => {
  valSoftness.textContent = softnessEl.value;
  if (currentMode === "standard") renderAtlasFromCache();
});

[enableLumaEl, edgeDilateEl, canvasSizeEl, paddingEl].forEach((el) =>
  el.addEventListener("input", () => {
    updateGridBadgeAndOverlay();
    if (currentMode === "standard") renderAtlasFromCache();
    else renderPackedAtlasFromCache();
  })
);

[colsEl, rowsEl].forEach((el) =>
  el.addEventListener("input", () => {
    updateGridBadgeAndOverlay();
    if (currentMode === "standard") extractSourceFrames();
    else extractAllPackerChannels();
  })
);

channelViewEl.addEventListener("change", updateDisplayChannelView);
showGridOverlayEl.addEventListener("input", updateGridBadgeAndOverlay);

btnBake.addEventListener("click", () => {
  if (currentMode === "standard") extractSourceFrames();
  else extractAllPackerChannels();
});

function getBaseFilename() {
  const layout = getLayout();
  const prefix = currentMode === "packer" ? "packed_rgba" : "flipbook";
  return `${prefix}_${layout.cols}x${layout.rows}_${layout.canvasSize}`;
}

btnDownload.addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = `${getBaseFilename()}.png`;
  link.href = rawAtlasCanvas.toDataURL("image/png");
  link.click();
});

btnExportJson.addEventListener("click", () => {
  const layout = getLayout();
  const baseName = getBaseFilename();

  const metadata = {
    tool: "flipbook-atlas-baker",
    version: "1.1",
    mode: currentMode,
    textureFile: `${baseName}.png`,
    sources:
      currentMode === "standard"
        ? { main: loadedSourceFiles?.[0]?.name || "unknown" }
        : {
            r: packSources.r?.[0]?.name || null,
            g: packSources.g?.[0]?.name || null,
            b: packSources.b?.[0]?.name || null,
            a: packSources.a?.[0]?.name || null,
          },
    atlas: {
      canvasSize: layout.canvasSize,
      columns: layout.cols,
      rows: layout.rows,
      totalSlots: layout.cols * layout.rows,
      validFrames: lastBakedFrameCount,
      cellWidthPx: layout.cellWidth,
      cellHeightPx: layout.cellHeight,
      frameWidthPx: layout.frameWidth,
      frameHeightPx: layout.frameHeight,
      safePaddingPx: layout.padding,
      edgeDilate: edgeDilateEl.checked,
    },
    shaderUV: {
      cellScaleU: Number((1 / layout.cols).toFixed(6)),
      cellScaleV: Number((1 / layout.rows).toFixed(6)),
      paddingInsetU: Number((layout.padding / layout.canvasSize).toFixed(6)),
      paddingInsetV: Number((layout.padding / layout.canvasSize).toFixed(6)),
    },
    playback: {
      fps: Number(previewFpsEl.value),
      trimStartPct: Number(trimStartEl.value),
      trimEndPct: Number(trimEndEl.value),
    },
    lumaToAlpha: {
      enabled: currentMode === "standard" && enableLumaEl.checked,
      blackThreshold: Number(thresholdEl.value),
      edgeSoftness: Number(softnessEl.value),
    },
  };

  const blob = new Blob([JSON.stringify(metadata, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = `${baseName}.json`;
  link.href = url;
  link.click();
  URL.revokeObjectURL(url);

  diagnosticsBar.textContent = `Exported engine metadata: ${baseName}.json`;
});

// WebGL2 프리뷰어 컨트롤
btnPlayPause.addEventListener("click", () => {
  player.isPlaying = !player.isPlaying;
  btnPlayPause.textContent = player.isPlaying ? "Pause" : "Play";
});

previewFpsEl.addEventListener("change", () => {
  player.fps = Number(previewFpsEl.value);
});

previewBgEl.addEventListener("change", () => {
  previewStage.className = `preview-stage ${previewBgEl.value}`;
});

updateGridBadgeAndOverlay();