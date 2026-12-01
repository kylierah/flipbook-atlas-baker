/**
 * 브라우저 비디오 디코더를 이용해 .mp4/.webm의 지정 구간(trimStart ~ trimEnd)에서 균등 간격으로 N개 프레임을 추출
 */
export async function extractFramesFromVideo(file, targetFrameCount, options = {}) {
  const { trimStart = 0.0, trimEnd = 1.0 } = options;

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("Failed to load video metadata."));
    });

    const duration = video.duration;
    const safeStart = Math.max(0, Math.min(0.98, trimStart));
    const safeEnd = Math.max(safeStart + 0.01, Math.min(1.0, trimEnd));

    const startTime = duration * safeStart;
    const endTime = Math.max(startTime + 0.01, duration * Math.min(safeEnd, 0.98));
    const span = endTime - startTime;

    const frames = [];
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = video.videoWidth;
    tempCanvas.height = video.videoHeight;
    const tempCtx = tempCanvas.getContext("2d", { willReadFrequently: true });

    for (let i = 0; i < targetFrameCount; i++) {
      const time =
        targetFrameCount === 1 ? startTime : startTime + (i / (targetFrameCount - 1)) * span;
      video.currentTime = time;

      await new Promise((resolve) => {
        video.onseeked = resolve;
      });

      tempCtx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
      tempCtx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);

      const bitmap = await createImageBitmap(tempCanvas);
      frames.push(bitmap);
    }

    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 64x64 저해상도 스캔 버퍼로 프레임별 총 발광 픽셀량을 측정하고,
 * 피크 프레임(최대 발광량)의 5% 미만인 빈/잔상 프레임 구간을 자동으로 잘라냄
 */
export async function detectActiveVideoRange(file, options = {}) {
  const { lumaCutoff = 40, peakThresholdRatio = 0.05, sampleSteps = 48 } = options;

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("Failed to load video metadata."));
    });

    const duration = video.duration * 0.98;
    const scanCanvas = document.createElement("canvas");
    scanCanvas.width = 64;
    scanCanvas.height = 64;
    const scanCtx = scanCanvas.getContext("2d", { willReadFrequently: true });

    const counts = [];
    let maxCount = 0;

    for (let i = 0; i < sampleSteps; i++) {
      const ratio = i / (sampleSteps - 1);
      video.currentTime = ratio * duration;

      await new Promise((resolve) => {
        video.onseeked = resolve;
      });

      scanCtx.drawImage(video, 0, 0, 64, 64);
      const data = scanCtx.getImageData(0, 0, 64, 64).data;

      let activePixels = 0;
      for (let p = 0; p < data.length; p += 4) {
        const luma = data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
        if (luma >= lumaCutoff) {
          activePixels++;
        }
      }

      counts.push(activePixels);
      if (activePixels > maxCount) maxCount = activePixels;
    }

    if (maxCount === 0) {
      return { trimStart: 0, trimEnd: 100 };
    }

    // 피크 프레임 픽셀 수의 5% 이상을 유지하는 첫/마지막 스텝 탐색
    const cutoffCount = Math.max(10, Math.floor(maxCount * peakThresholdRatio));
    let firstActiveStep = -1;
    let lastActiveStep = -1;

    for (let i = 0; i < sampleSteps; i++) {
      if (counts[i] >= cutoffCount) {
        if (firstActiveStep === -1) firstActiveStep = i;
        lastActiveStep = i;
      }
    }

    if (firstActiveStep === -1 || lastActiveStep <= firstActiveStep) {
      return { trimStart: 0, trimEnd: 100 };
    }

    const startPct = Math.max(0, Math.floor(((firstActiveStep - 1) / (sampleSteps - 1)) * 100));
    const endPct = Math.min(100, Math.ceil(((lastActiveStep + 1) / (sampleSteps - 1)) * 100));

    return { trimStart: startPct, trimEnd: Math.max(startPct + 5, endPct) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 여러 장의 PNG/이미지 시퀀스 파일을 ImageBitmap 배열로 로드
 */
export async function loadImageSequence(files) {
  const sorted = Array.from(files).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  );
  const bitmaps = await Promise.all(sorted.map((f) => createImageBitmap(f)));
  return bitmaps;
}