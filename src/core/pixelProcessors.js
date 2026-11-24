/**
 * Luma-to-Alpha 추출 및 Unpremultiply (검은 배경 잔상 제거)
 */
export function applyLumaToAlpha(imageData, options = {}) {
  const {
    threshold = 0.03,
    softness = 0.18,
    unpremultiply = true,
  } = options;

  const data = imageData.data;
  const minLuma = Math.max(0, threshold);
  const maxLuma = Math.min(1, minLuma + Math.max(0.001, softness));
  const invRange = 1 / (maxLuma - minLuma);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;

    // 폭발/발광 이펙트는 채널 최댓값(Max RGB)과 휘도(Luma)를 혼합해 채도 보존
    const maxCh = Math.max(r, g, b);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const energy = Math.max(maxCh, luma);

    // Smoothstep 기반 알파 램프 계산
    let t = Math.max(0, Math.min(1, (energy - minLuma) * invRange));
    const alpha = t * t * (3 - 2 * t);

    if (unpremultiply && alpha > 0.001) {
      data[i] = Math.min(255, Math.round((r / alpha) * 255));
      data[i + 1] = Math.min(255, Math.round((g / alpha) * 255));
      data[i + 2] = Math.min(255, Math.round((b / alpha) * 255));
    }

    data[i + 3] = Math.round(alpha * 255);
  }
}

/**
 * Safe Padding 여백으로 외곽 픽셀 색상을 복제(Edge Dilate)해 Mipmap 번짐 방지
 */
export function applyEdgePadding(ctx, x, y, w, h, padding) {
  if (padding <= 0) return;

  // 상단 1px -> 위쪽 패딩으로 복제
  ctx.drawImage(ctx.canvas, x, y, w, 1, x, y - padding, w, padding);
  // 하단 1px -> 아래쪽 패딩으로 복제
  ctx.drawImage(ctx.canvas, x, y + h - 1, w, 1, x, y + h, w, padding);
  // 좌측 1px (상하 패딩 포함) -> 왼쪽 패딩으로 복제
  ctx.drawImage(ctx.canvas, x, y - padding, 1, h + padding * 2, x - padding, y - padding, padding, h + padding * 2);
  // 우측 1px (상하 패딩 포함) -> 오른쪽 패딩으로 복제
  ctx.drawImage(ctx.canvas, x + w - 1, y - padding, 1, h + padding * 2, x + w, y - padding, padding, h + padding * 2);
}