import fragmentSource from './aurora.frag.glsl?raw';

const VERTEX_SOURCE = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const MAX_PIXEL_RATIO = 1.5;
const TIME_OFFSET = 40;

type TRgb = [number, number, number];

export interface IAuroraLook {
  power: number;
  focus: number;
  lift: number;
  stars: number;
}

export interface IAurora {
  setLook: (look: IAuroraLook) => void;
  setTint: (color: string | null) => void;
  pulse: () => void;
}

const DEFAULT_TINT: TRgb = [0.05, 1, 0.55];
const LOOK_KEYS = ['power', 'focus', 'lift', 'stars'] as const;

function hexToTint(color: string): TRgb {
  const channel = (offset: number) =>
    Math.pow(parseInt(color.slice(offset, offset + 2), 16) / 255, 1.8);
  return [channel(1), channel(3), channel(5)];
}

function createProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  const sources: [number, string][] = [
    [gl.VERTEX_SHADER, VERTEX_SOURCE],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ];

  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }

  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export function createAurora(canvas: HTMLCanvasElement, reducedMotion: boolean): IAurora | null {
  const gl = canvas.getContext('webgl', { antialias: false });
  const program = gl && createProgram(gl);
  if (!gl || !program) return null;

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = {
    res: uniform('res'),
    mouse: uniform('mouse'),
    time: uniform('time'),
    pulse: uniform('pulse'),
    tint: uniform('tint'),
    power: uniform('power'),
    focus: uniform('focus'),
    lift: uniform('lift'),
    stars: uniform('stars'),
  };

  const look: IAuroraLook = { power: 0, focus: 0, lift: 0, stars: 0 };
  const tint: TRgb = [...DEFAULT_TINT];
  const mouse = [0.5, 0.5];
  let targetLook = { ...look };
  let targetTint = DEFAULT_TINT;
  let targetMouse = [0.5, 0.5];
  let pulseAt: number | null = null;
  let last = performance.now();

  const resize = () => {
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const approach = (values: number[], targets: number[], amount: number) => {
    targets.forEach((target, i) => {
      values[i] += (target - values[i]) * amount;
    });
  };

  const draw = (now: number) => {
    const delta = Math.min((now - last) / 1000, 0.05);
    last = now;

    const ease = reducedMotion ? 1 : 1 - Math.exp(-delta * 2);
    for (const key of LOOK_KEYS) {
      look[key] += (targetLook[key] - look[key]) * ease;
      gl.uniform1f(uniforms[key], look[key]);
    }
    approach(tint, targetTint, ease);
    approach(mouse, targetMouse, 1 - Math.exp(-delta * 4));

    const pulse = pulseAt === null ? -1 : Math.max(0, (now - pulseAt) / 1000);
    gl.uniform2f(uniforms.res, canvas.width, canvas.height);
    gl.uniform2f(uniforms.mouse, mouse[0], mouse[1]);
    gl.uniform1f(uniforms.time, reducedMotion ? TIME_OFFSET : TIME_OFFSET + now / 1000);
    gl.uniform1f(uniforms.pulse, pulse);
    gl.uniform3fv(uniforms.tint, tint);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    requestAnimationFrame(draw);
  };

  addEventListener('resize', resize);
  if (!reducedMotion) {
    addEventListener('pointermove', (e) => {
      targetMouse = [e.clientX / innerWidth, 1 - e.clientY / innerHeight];
    });
  }

  resize();
  requestAnimationFrame(draw);

  return {
    setLook: (next) => {
      targetLook = next;
    },
    setTint: (color) => {
      targetTint = color ? hexToTint(color) : DEFAULT_TINT;
    },
    pulse: () => {
      if (!reducedMotion) pulseAt = performance.now();
    },
  };
}
