/**
 * 브라우저 비디오 디코더를 이용해 .mp4/.webm에서 균등 간격으로 N개 프레임을 추출
 */
export async function extractFramesFromVideo(file, targetFrameCount) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;

  await new Promise((resolve, reject) => {
    video.onloadedmetadata = resolve;
    video.onerror = () => reject(new Error("Failed to load video metadata."));
  });

  const duration = video.duration;
  const frames = [];
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = video.videoWidth;
  tempCanvas.height = video.videoHeight;
  const tempCtx = tempCanvas.getContext("2d", { willReadFrequently: true });

  for (let i = 0; i < targetFrameCount; i++) {
    // 마지막 프레임 블랙아웃 방지를 위해 duration * 0.99 범위 내에서 균등 샘플링
    const time = targetFrameCount === 1 ? 0 : (i / (targetFrameCount - 1)) * (duration * 0.98);
    video.currentTime = time;

    await new Promise((resolve) => {
      video.onseeked = resolve;
    });

    tempCtx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
    tempCtx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);

    const bitmap = await createImageBitmap(tempCanvas);
    frames.push(bitmap);
  }

  URL.revokeObjectURL(url);
  return frames;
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