# Flipbook Atlas Baker

**영상·시퀀스 4개를 넣으면 `R/G/B/A` SubUV 아틀라스를 굽고 실시간 루프까지 미리 돌려보는 웹 기반 VFX 유틸리티**
> 게임 엔진에 임포트하기 전 단계에서 반복적인 수동 왕복(Round-tripping) 없이 루프와 채널 합성을 사전 검증하고, 즉시 유니티·언리얼 프로토타입 씬에 투입할 수 있는 레디메이드(Engine-ready) 아틀라스를 생성합니다.

* **라이브 데모:** [https://flipbook-atlas-baker.vercel.app/](https://flipbook-atlas-baker.vercel.app/)
* **저장소(Repository):** `https://github.com/kylierah/flipbook-atlas-baker`

<img width="1280" height="720" alt="atlas-baker" src="https://github.com/user-attachments/assets/6b734d60-11ad-403c-a918-cd4d07842d40" />
*▲ 브라우저 탭 하나에서 영상 프레임 추출, 배경 제거, 4채널 RGBA 패킹, 실시간 WebGL2 SubUV 프리뷰까지 한 번에 처리하는 워크플로우*

---

## 프로젝트 개요 (Overview)

**Flipbook Atlas Baker**는 원본 모션 클립(영상/이미지 시퀀스)과 게임 엔진용 셰이더 텍스처 사이의 번거로운 작업 과정을 하나로 이어주는 클라이언트 사이드 웹 툴입니다.

리얼타임 VFX 아티스트가 이펙트 하나를 준비하고 검증하기 위해 영상 편집기, 포토샵, 게임 엔진을 수차례 오가는 대신, **브라우저 탭 하나**에서 프레임 추출, 검은 배경 알파 변환, 최대 4개의 독립적인 흑백 마스크를 단일 `RGBA` 아틀라스로 패킹하는 작업, 그리고 실시간 SubUV 애니메이션 프리뷰까지 한 번에 끝낼 수 있습니다.

### 테스트 데이터셋 (AI-Generated Test VFX Passes)

<img width="1540" height="600" alt="AIgen Sources" src="https://github.com/user-attachments/assets/1224613b-8852-4439-a391-64a9141bf540" />
*▲ 데모에 사용된 원본 VFX 모션 클립 6종 (Omni 1.2 및 Veo 3.1 생성 — 상단: 충격파 링, 스모크 마스크, 방사형 코어 등 흑백 패스 /<br>
하단: 플레어 및 폭발 클립 — 루미넌스-알파 변환 및 채널 패킹 검증용)*

---

## 기획 배경 및 기존 툴의 한계

블리자드 GDC *VFX Bootcamp* 및 에픽게임즈(Epic Games)의 *Real-Time Best Practices* 등 현업 리얼타임 VFX 파이프라인에서는 게임 엔진의 텍스처 샘플러(Texture Sampler) 한도를 지키고 VRAM 메모리 점유율을 절반으로 줄이기 위해, 불꽃·연기·왜곡 같은 개별 흑백 마스크를 한 장의 텍스처 내 **`R`, `G`, `B`, `A` 채널에 각각 패킹**하여 셰이더에서 조합합니다.

하지만 기존의 경량 유틸리티들은 '시퀀스 아틀라스 정렬'과 '정적 채널 패킹' 기능이 서로 다른 도구로 분리되어 있어, 무거운 스튜디오 노드 툴(Houdini 등)을 쓰지 않는 한 단일 파이프라인 내에서 연속적으로 처리하기 어렵습니다.

| 기존 툴 분류 | 대표 예시 | 가능한 기능 | 한계점 (워크플로우 병목) |
| :--- | :--- | :--- | :--- |
| **일반 스프라이트 시트 패커** | TexturePacker, rTexPacker | 이미지 시퀀스를 균일한 격자(Atlas)로 정렬 | **`R/G/B/A` 채널 패킹 불가:** 풀컬러 시트만 출력하며 채널별 흑백 마스크 분리 패킹 미지원 |
| **정적 채널 패커** | KatTools, XO3D Labs, SQLPY | 정지 이미지 4장을 `R/G/B/A` 한 장으로 병합 | **영상 추출 및 애니메이션 재생 불가:** 정적 3D PBR(ORM) 맵 전용이라 플립북 프리뷰 부재 |
| **스튜디오 노드 툴 / CLI 스크립트** | Houdini COPs, Substance Designer, Python CLI | 플립북 슬라이싱과 채널 패킹 모두 자동화 | **전용 워크플로우 부재:** 범용 노드 툴(Houdini COPs)이나 CLI 스크립트는 매번 채널 매핑 네트워크를 직접 구성해야 하며, 패킹 직후 실시간 SubUV 루프를 즉시 확인할 수 있는 전용 뷰어를 제공하지 않습니다. |

**Flipbook Atlas Baker**는
별도의 설치나 서버 업로드 지연 없이 웹 브라우저만으로 **① 영상/시퀀스 프레임 추출 → ② 루미넌스 기반 알파(배경 제거) 처리 → ③ 4채널 `R/G/B/A` 패킹 → ④ 실시간 WebGL2 SubUV 재생 검증**을 단일 환경에 통합했습니다.

---

## 주요 기능 및 기술 아키텍처 (Features & Architecture)

Vanilla JavaScript(ES Modules), WebGL2, Vite를 기반으로 모듈형으로 설계되었습니다.

* **클라이언트 사이드 영상/시퀀스 추출 (`videoExtractor.js`):** HTML5 `<video>` 및 Offscreen Canvas 2D API를 활용해 별도 백엔드 없이 브라우저 내에서 지정한 FPS로 프레임을 추출합니다.
* **자동 그리드 계산 및 픽셀 합성 (`gridMath.js`, `pixelProcessors.js`):** WebGL2의 `MAX_TEXTURE_SIZE` 제한 내에서 최적의 가로×세로(`Cols × Rows`) 그리드 크기를 자동 계산하고, 루미넌스 매핑으로 검은 배경을 투명으로 변환한 뒤 각 소스를 `R`, `G`, `B`, `A` 채널에 패킹합니다.
* **실시간 WebGL2 SubUV 플레이어:** 커스텀 GLSL 프래그먼트 셰이더를 통해 내보내기(Export) 전 단계에서 플립북 루프 속도, 그리드 정렬 상태, 개별 `R/G/B/A` 채널 분리 뷰를 60fps로 즉시 확인합니다.
* **엔진 호환 에셋 출력:** 패킹된 `.png` 아틀라스 파일과 함께 Unity, Unreal Engine 및 커스텀 WebGL 셰이더에 바로 입력할 수 있는 그리드 메타데이터(`Cols`, `Rows`, `Total Frames`, `FPS`)를 제공합니다.

<img width="2240" height="1260" alt="WEBGL2 SUBUV PREVIEW" src="https://github.com/user-attachments/assets/dad42cfe-8bd5-4187-b682-1de3d2242e58" />
*▲ 패킹된 RGBA 아틀라스 그리드와 WebGL2 셰이더 기반 개별 채널(R/G/B/A) 분리 프리뷰 화면*

---

## 실행 방법 및 Unity 연동 가이드 (Quick Start)

### 로컬 환경 실행
```bash
git clone [https://github.com/kylierah/flipbook-atlas-baker.git](https://github.com/kylierah/flipbook-atlas-baker.git)
cd flipbook-atlas-baker
npm install
npm run dev
