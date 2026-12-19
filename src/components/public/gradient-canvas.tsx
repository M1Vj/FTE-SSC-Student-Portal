"use client";

import { useEffect, useRef } from "react";

const VERTEX_SHADER = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod289(i);
  vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0))
      + i.x + vec4(0.0, i1.x, i2.x, 1.0));

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm(vec3 p) {
  float amplitude = 0.5;
  float sum = 0.0;
  for (int i = 0; i < 4; i++) {
    sum += amplitude * snoise(p);
    p *= 2.02;
    amplitude *= 0.5;
  }
  return sum;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float aspect = u_res.x / u_res.y;
  vec2 p = uv;
  p.x *= aspect;

  float drift = u_time * 0.045;
  vec3 q = vec3(p * 1.35 + u_mouse * 0.08, drift);
  float n1 = fbm(q);
  float n2 = fbm(q * 1.35 + vec3(3.7, 1.3, n1 * 0.55) + u_time * 0.02);

  vec3 deepBlue = vec3(0.016, 0.031, 0.220);
  vec3 royalBlue = vec3(0.012, 0.180, 0.620);
  vec3 electric = vec3(0.000, 0.353, 0.831);
  vec3 violet = vec3(0.388, 0.357, 1.000);
  vec3 cyan = vec3(0.000, 0.831, 1.000);
  vec3 coral = vec3(1.000, 0.486, 0.388);
  vec3 amber = vec3(1.000, 0.651, 0.000);

  float band1 = n1 * 0.5 + 0.5;
  float band2 = n2 * 0.5 + 0.5;

  vec3 col = mix(deepBlue, royalBlue, smoothstep(-0.65, 0.55, n1));
  col = mix(col, electric, smoothstep(0.05, 0.85, band2));
  col = mix(col, violet, smoothstep(0.45, 0.95, band1) * smoothstep(0.30, 0.80, band2));
  col = mix(col, cyan, smoothstep(0.68, 1.00, band2) * smoothstep(0.55, 0.95, band1) * 0.75);
  col = mix(col, coral, smoothstep(0.78, 1.10, band1 + band2 - 0.5) * 0.42);
  col = mix(col, amber, smoothstep(0.92, 1.22, band1 + band2 - 0.5) * 0.25);

  col *= 1.0 - 0.26 * pow(uv.y, 3.0);
  col += (hash(gl_FragCoord.xy) - 0.5) * 0.045;

  gl_FragColor = vec4(col, 1.0);
}
`;

/** Keep the animated hero expressive without allocating a 2x backing store on every device. */
export function getGradientCanvasDpr(viewportWidth: number, devicePixelRatio: number): number {
  const maxDpr = viewportWidth > 0 && viewportWidth <= 767 ? 1 : 1.5;
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, maxDpr);
}

export const GRADIENT_FRAME_INTERVAL_MS = 1000 / 40;

export function shouldRenderGradientFrame(
  now: number,
  lastFrameTime: number | null,
  frameInterval = GRADIENT_FRAME_INTERVAL_MS,
): boolean {
  return lastFrameTime === null || now - lastFrameTime >= frameInterval;
}

export type GradientCanvasActivityState = {
  visible: boolean;
  documentHidden: boolean;
  reducedMotion: boolean;
};

/** IntersectionObserver reports boundary crossings with a zero ratio. Those do not render pixels. */
export function isGradientCanvasVisible(
  entry: Pick<IntersectionObserverEntry, "isIntersecting" | "intersectionRatio">,
): boolean {
  return entry.isIntersecting && entry.intersectionRatio > 0;
}

/** The RAF loop is only allowed while the canvas is visible and motion is permitted. */
export function shouldRunGradientCanvas(state: GradientCanvasActivityState): boolean {
  return state.visible && !state.documentHidden && !state.reducedMotion;
}

/** A reduced-motion canvas may paint one static frame, but never while hidden/offscreen. */
export function shouldRenderGradientCanvasFrame(
  state: Pick<GradientCanvasActivityState, "visible" | "documentHidden">,
): boolean {
  return state.visible && !state.documentHidden;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function GradientCanvas({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });
    if (!gl) return undefined;

    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vertexShader || !fragmentShader || !program) {
      if (vertexShader) gl.deleteShader(vertexShader);
      if (fragmentShader) gl.deleteShader(fragmentShader);
      if (program) gl.deleteProgram(program);
      return undefined;
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return undefined;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const positionLocation = gl.getAttribLocation(program, "a_pos");
    if (positionLocation < 0) {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      return undefined;
    }
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    const resolutionUniform = gl.getUniformLocation(program, "u_res");
    const timeUniform = gl.getUniformLocation(program, "u_time");
    const mouseUniform = gl.getUniformLocation(program, "u_mouse");

    // Start paused until IntersectionObserver delivers its initial entry. This avoids
    // burning frames when a deep-linked page mounts the hero outside the viewport.
    let visible = false;
    let running = false;
    let frame: number | null = null;
    let runToken = 0;
    let lastDrawAt: number | null = null;
    const targetMouse = [0, 0];
    const mouse = [0, 0];
    const start = performance.now();

    const resize = () => {
      const dpr = getGradientCanvasDpr(window.innerWidth, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      gl.uniform2f(resolutionUniform, canvas.width, canvas.height);
    };

    const draw = (now: number) => {
      if (
        !shouldRenderGradientCanvasFrame({
          visible,
          documentHidden: document.hidden,
        })
      ) {
        return;
      }
      mouse[0] += (targetMouse[0] - mouse[0]) * 0.03;
      mouse[1] += (targetMouse[1] - mouse[1]) * 0.03;
      gl.uniform1f(timeUniform, (now - start) / 1000);
      gl.uniform2f(mouseUniform, mouse[0], mouse[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const loop = (now: number) => {
      const activeToken = runToken;
      if (!running || activeToken === 0) {
        frame = null;
        return;
      }
      if (shouldRenderGradientFrame(now, lastDrawAt)) {
        lastDrawAt = now;
        draw(now);
      }
      // Visibility/document events can stop the loop while a callback is running.
      // Do not enqueue another RAF from that stale callback.
      if (!running || activeToken !== runToken) {
        frame = null;
        return;
      }
      frame = requestAnimationFrame(loop);
    };

    const sync = () => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const shouldRun = shouldRunGradientCanvas({
        visible,
        documentHidden: document.hidden,
        reducedMotion: reduced,
      });
      if (shouldRun && !running) {
        running = true;
        runToken += 1;
        frame = requestAnimationFrame(loop);
      } else if (!shouldRun && running) {
        running = false;
        runToken += 1;
        if (frame !== null) {
          cancelAnimationFrame(frame);
        }
        frame = null;
      }
    };

    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);

    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        visible = isGradientCanvasVisible(entry);
        sync();
      },
      { threshold: 0 },
    );
    intersectionObserver.observe(canvas);

    const onVisibilityChange = () => sync();
    document.addEventListener("visibilitychange", onVisibilityChange);

    const onPointerMove = (event: PointerEvent) => {
      targetMouse[0] = (event.clientX / window.innerWidth) * 2 - 1;
      targetMouse[1] = -((event.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMediaChange = () => {
      if (
        mediaQuery.matches &&
        shouldRenderGradientCanvasFrame({
          visible,
          documentHidden: document.hidden,
        })
      ) {
        draw(performance.now());
      }
      sync();
    };
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", onMediaChange);
    }

    if (mediaQuery.matches) {
      if (shouldRenderGradientCanvasFrame({ visible, documentHidden: document.hidden })) {
        draw(start);
      }
    } else {
      sync();
    }

    return () => {
      running = false;
      runToken += 1;
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
      frame = null;
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointermove", onPointerMove);
      if (mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener("change", onMediaChange);
      }
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
