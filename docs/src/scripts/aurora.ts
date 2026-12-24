const VERTEX_SOURCE = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const MAX_PIXEL_RATIO = 1.5;
const TIME_OFFSET = 40;
const TINT = [0.05, 1, 0.55] as const;
const LOOK = { power: 0.95, focus: 0, lift: 0.06, stars: 1, pulse: -1 };

function createProgram(gl: WebGLRenderingContext, fragmentSource: string): WebGLProgram | null {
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

export function startAurora(canvas: HTMLCanvasElement, fragmentSource: string): void {
  const gl = canvas.getContext('webgl', { antialias: false });
  const program = gl && createProgram(gl, fragmentSource);
  if (!gl || !program) return;

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const time = uniform('time');
  const res = uniform('res');
  gl.uniform3fv(uniform('tint'), TINT);
  gl.uniform2f(uniform('mouse'), 0.5, 0.5);
  for (const [name, value] of Object.entries(LOOK)) gl.uniform1f(uniform(name), value);

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true;
  let frame = 0;

  const draw = (now: number) => {
    frame = 0;
    gl.uniform1f(time, reducedMotion.matches ? TIME_OFFSET : TIME_OFFSET + now / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.dataset.ready = '';
    if (visible && !reducedMotion.matches) schedule();
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  new ResizeObserver(() => {
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(res, canvas.width, canvas.height);
    schedule();
  }).observe(canvas);

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) schedule();
  }).observe(canvas);

  reducedMotion.addEventListener('change', schedule);
}
