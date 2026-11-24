// src/core/gridMath.js

/**
 * Power-of-Two(POT) 캔버스 내에서 정수 픽셀 크기와 안전 패딩을 보장하는 레이아웃 계산기
 * 예: 1024px 캔버스에 10x10 그리드 + 2px 패딩 입력 시
 * -> 셀당 할당 102px, 실제 콘텐츠 영역 98x98px(정수), 좌우상하 2px 안전 여백 확보
 */
export function calculateAtlasLayout({
  canvasSize = 1024, // 512, 1024, 2048, 4096
  cols = 8,
  rows = 8,
  padding = 2,       // 프레임 간 안전 여백 (px)
}) {
  // 1. 각 셀이 차지할 수 있는 최대 정수 픽셀 크기 (버림 처리로 캔버스 초과 방지)
  const cellWidth = Math.floor(canvasSize / cols);
  const cellHeight = Math.floor(canvasSize / rows);

  // 2. 패딩을 제외한 실제 프레임 이미지가 그려질 정수 크기
  const frameWidth = Math.max(1, cellWidth - padding * 2);
  const frameHeight = Math.max(1, cellHeight - padding * 2);

  // 3. 남는 자투리 픽셀 (예: 1024 - 102*10 = 4px)
  const unusedWidth = canvasSize - cellWidth * cols;
  const unusedHeight = canvasSize - cellHeight * rows;

  // 4. 게임 엔진(UE5/Unity)에서 사용할 정확한 UV 스케일 및 오프셋 정보
  const uvScale = {
    u: frameWidth / canvasSize,
    v: frameHeight / canvasSize,
  };

  return {
    canvasSize,
    cols,
    rows,
    padding,
    cellWidth,
    cellHeight,
    frameWidth,
    frameHeight,
    unusedWidth,
    unusedHeight,
    uvScale,
    isExactFit: unusedWidth === 0 && unusedHeight === 0,
  };
}