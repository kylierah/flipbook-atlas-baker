/**
 * WebGL2 기반 실시간 SubUV 아틀라스 플레이어
 * Safe Padding이 적용된 정수 셀 영역만 정확히 샘플링하여 인게임 렌더링을 시뮬레이션
 */
export class SubUVPlayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false });
    if (!this.gl) throw new Error("WebGL2 not supported.");

    this.fps = 24;
    this.isPlaying = true;
    this.currentFrame = 0;
    this.lastTimestamp = 0;
    this.accumulator = 0;

    this.layout = { canvasSize: 1024, cols: 8, rows: 8, padding: 2 };
    this.totalFrames = 64;

    this._initShaders();
    this._initTexture();
    this._startLoop();
  }

  _initShaders() {
    const gl = this.gl;

    const vsSource = `#version 300 es
      in vec2 a_pos;
      in vec2 a_uv;
      out vec2 v_uv;
      void main() {
        v_uv = a_uv;
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;

    const fsSource = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      out vec4 outColor;

      uniform sampler2D u_atlas;
      uniform vec2 u_grid;       // (cols, rows)
      uniform float u_frame;     // 현재 프레임 인덱스
      uniform vec2 u_padRatio;   // (padding / cellWidth, padding / cellHeight)

      void main() {
        float col = mod(u_frame, u_grid.x);
        float row = floor(u_frame / u_grid.x);

        // Safe Padding 안쪽의 실제 콘텐츠 UV 범위만 정확히 매핑
        vec2 cellSize = 1.0 / u_grid;
        vec2 padOffset = cellSize * u_padRatio;
        vec2 innerSize = cellSize - (padOffset * 2.0);

        vec2 cellOrigin = vec2(col, row) * cellSize;
        vec2 finalUV = cellOrigin + padOffset + (v_uv * innerSize);

        outColor = texture(u_atlas, finalUV);
      }
    `;

    const compile = (type, src) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      return shader;
    };

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vsSource));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(program);
    gl.useProgram(program);
    this.program = program;

    // 풀스크린 쿼드 버퍼 (WebGL UV Y축 반전 보정 포함)
    const quad = new Float32Array([
      -1, -1, 0, 1,
       1, -1, 1, 1,
      -1,  1, 0, 0,
       1,  1, 1, 0,
    ]);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(program, "a_pos");
    const aUv = gl.getAttribLocation(program, "a_uv");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);

    this.uGridLoc = gl.getUniformLocation(program, "u_grid");
    this.uFrameLoc = gl.getUniformLocation(program, "u_frame");
    this.uPadRatioLoc = gl.getUniformLocation(program, "u_padRatio");
  }

  _initTexture() {
    const gl = this.gl;
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  uploadAtlas(sourceCanvas, layout, validFrameCount) {
    const gl = this.gl;
    this.layout = layout;
    this.totalFrames = Math.max(1, validFrameCount);
    this.currentFrame = this.currentFrame % this.totalFrames;

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  _startLoop() {
    const tick = (now) => {
      if (this.lastTimestamp) {
        const dt = (now - this.lastTimestamp) / 1000;
        if (this.isPlaying) {
          this.accumulator += dt;
          const step = 1 / this.fps;
          if (this.accumulator >= step) {
            this.currentFrame = (this.currentFrame + Math.floor(this.accumulator / step)) % this.totalFrames;
            this.accumulator %= step;
          }
        }
      }
      this.lastTimestamp = now;
      this.render();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  render() {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.program);
    gl.uniform2f(this.uGridLoc, this.layout.cols, this.layout.rows);
    gl.uniform1f(this.uFrameLoc, this.currentFrame);
    gl.uniform2f(
      this.uPadRatioLoc,
      this.layout.padding / this.layout.cellWidth,
      this.layout.padding / this.layout.cellHeight
    );

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}