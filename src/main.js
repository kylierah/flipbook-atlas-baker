import { calculateAtlasLayout } from "./core/gridMath.js";
import { applyLumaToAlpha, applyEdgePadding } from "./core/pixelProcessors.js";
import { extractFramesFromVideo, loadImageSequence } from "./core/videoExtractor.js";
import { SubUVPlayer } from "./preview/subuvPlayer.js";

const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("file-input");
const sourceInfo = document.getElementById("source-info");
const diagnosticsBar = document.getElementById("diagnostics-bar");
const gridMathBadge = document.getElementById("grid-math-badge");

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

const showGridOverlayEl = document.getElementById("show-grid-overlay");
const btnBake = document.getElementById("btn-bake");
const btnDownload = document.getElementById("btn-download");

const atlasCanvas = document.getElementById("atlas-canvas");
const overlayCanvas = document.getElementById("overlay-canvas");
const atlasCtx = atlasCanvas.getContext("2d", { willReadFrequently: true });
const overlayCtx = overlayCanvas.getContext("2d");

const subuvCanvas = document.getElementById("subuv-canvas");
const previewStage = document.getElementById("preview-stage");
const btnPlayPause = document.getElementById("btn-play-pause");
const previewFpsEl = document.getElementById("preview-fps");
const previewBgEl = document.getElementById("preview-bg");

const player = new SubUVPlayer(subuvCanvas);

let loadedSourceFiles = null;
let cachedFrames = [];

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

// 1단계: 소스에서 프레임 추출하여 메모리에 안전하게 캐싱
async function extractSourceFrames() {
  if (!loadedSourceFiles || loadedSourceFiles.length === 0) return;

  const layout = getLayout();
  const totalSlots = layout.cols * layout.rows;

  btnBake.disabled = true;
  diagnosticsBar.textContent = "Extracting frames from source...";

  // 기존 비트맵 안전 해제
  cachedFrames.forEach((bmp) => {
    if (bmp && typeof bmp.close === "function") bmp.close();
  });
  cachedFrames = [];

  if (loadedSourceFiles[0].type.startsWith("video/")) {
    cachedFrames = await extractFramesFromVideo(loadedSourceFiles[0], totalSlots);
  } else {
    cachedFrames = await loadImageSequence(loadedSourceFiles);
  }

  renderAtlasFromCache();
}

// 2단계: 캐싱된 프레임으로 실시간 알파 추출 & 아틀라스 베이킹 + WebGL2 업로드
function renderAtlasFromCache() {
  if (!cachedFrames || cachedFrames.length === 0) return;

  const layout = getLayout();
  const totalSlots = layout.cols * layout.rows;

  atlasCanvas.width = layout.canvasSize;
  atlasCanvas.height = layout.canvasSize;
  atlasCtx.clearRect(0, 0, layout.canvasSize, layout.canvasSize);

  const frameBuffer = document.createElement("canvas");
  frameBuffer.width = layout.frameWidth;
  frameBuffer.height = layout.frameHeight;
  const fbCtx = frameBuffer.getContext("2d", { willReadFrequently: true });

  const useLuma = enableLumaEl.checked;
  const threshold = Number(thresholdEl.value);
  const softness = Number(softnessEl.value);
  const useDilate = edgeDilateEl.checked;

  const count = Math.min(cachedFrames.length, totalSlots);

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

    atlasCtx.drawImage(frameBuffer, destX, destY);

    if (useDilate && layout.padding > 0) {
      applyEdgePadding(atlasCtx, destX, destY, layout.frameWidth, layout.frameHeight, layout.padding);
    }
  }

  // 우측 WebGL2 SubUV 뷰포트에 즉시 텍스처 업로드
  player.uploadAtlas(atlasCanvas, layout, count);

  updateGridBadgeAndOverlay();
  btnBake.disabled = false;
  btnDownload.disabled = false;
  diagnosticsBar.textContent = `Live Baked ${count}/${totalSlots} frames (${layout.canvasSize}×${layout.canvasSize} POT).`;
}

// 파일 드롭 & 선택 이벤트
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
  sourceInfo.textContent =
    files.length === 1 ? `Loaded: ${files[0].name}` : `Loaded sequence: ${files.length} images`;
  extractSourceFrames();
}

// 슬라이더 & 체크박스 실시간 반응 (동기 함수 호출로 지연 0ms)
thresholdEl.addEventListener("input", () => {
  valThreshold.textContent = thresholdEl.value;
  renderAtlasFromCache();
});

softnessEl.addEventListener("input", () => {
  valSoftness.textContent = softnessEl.value;
  renderAtlasFromCache();
});

[enableLumaEl, edgeDilateEl, canvasSizeEl, paddingEl].forEach((el) =>
  el.addEventListener("input", () => {
    updateGridBadgeAndOverlay();
    renderAtlasFromCache();
  })
);

[colsEl, rowsEl].forEach((el) =>
  el.addEventListener("input", () => {
    updateGridBadgeAndOverlay();
    extractSourceFrames();
  })
);

showGridOverlayEl.addEventListener("input", updateGridBadgeAndOverlay);
btnBake.addEventListener("click", extractSourceFrames);

btnDownload.addEventListener("click", () => {
  const layout = getLayout();
  const link = document.createElement("a");
  link.download = `flipbook_${layout.cols}x${layout.rows}_${layout.canvasSize}.png`;
  link.href = atlasCanvas.toDataURL("image/png");
  link.click();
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