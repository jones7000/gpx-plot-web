import { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap, MercatorCoordinate } from 'maplibre-gl';

const LINE_WIDTH = 4;
const FLOATS_PER_VERTEX = 7;
/** How visible the parts of a track are that lie below the terrain, as GPS heights are often a bit too low */
const HIDDEN_PART_OPACITY = 0.3;

const VERTEX_SHADER = `#version 300 es
uniform mat4 u_matrix;
uniform vec2 u_half_viewport;
uniform float u_half_width;
in vec3 a_position;
in vec3 a_other_end;
in float a_side;

void main() {
  vec4 position = u_matrix * vec4(a_position, 1.0);
  vec4 otherEnd = u_matrix * vec4(a_other_end, 1.0);
  // Segments that reach behind the camera can't be projected onto the screen
  if (position.w <= 0.0 || otherEnd.w <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 toOtherEnd = otherEnd.xy / otherEnd.w * u_half_viewport - position.xy / position.w * u_half_viewport;
  vec2 direction = length(toOtherEnd) < 0.001 ? vec2(1.0, 0.0) : normalize(toOtherEnd);
  // Sideways for the width, and backwards to close the gap to the next segment at a bend
  vec2 offset = (vec2(-direction.y, direction.x) * a_side - direction) * u_half_width;
  gl_Position = vec4(position.xy + offset / u_half_viewport * position.w, position.zw);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform vec4 u_color;
out vec4 fragColor;

void main() {
  fragColor = u_color;
}`;

export interface ElevatedLine {
  /** All positions are relative to this mercator coordinate, as 32-bit floats would otherwise only be accurate to a few metres */
  origin: [number, number, number];
  vertices: Float32Array;
  indices: Uint32Array;
}

/** Turns tracks of [lng, lat, height] into one quad per segment. The heights are multiplied to match the exaggerated terrain. */
export function buildElevatedLine(tracks: number[][][], exaggeration: number): ElevatedLine {
  const vertices: number[] = [];
  const indices: number[] = [];
  let origin: [number, number, number] | undefined;

  tracks.forEach(track => {
    let previous: [number, number, number] | undefined;
    track.forEach(([lng, lat, height]) => {
      const { x, y, z } = MercatorCoordinate.fromLngLat([lng, lat], height * exaggeration);
      origin ??= [x, y, z];
      const point: [number, number, number] = [x - origin[0], y - origin[1], z - origin[2]];
      if (previous && point.every((value, i) => value === previous![i])) return;

      if (previous) {
        const first = vertices.length / FLOATS_PER_VERTEX;
        // The direction to the other end is opposite at both ends, and so is the meaning of the side
        vertices.push(
          ...previous, ...point, 1,
          ...previous, ...point, -1,
          ...point, ...previous, -1,
          ...point, ...previous, 1
        );
        indices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
      }
      previous = point;
    });
  });

  return { origin: origin ?? [0, 0, 0], vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** Moves the origin of a column-major matrix, in 64-bit floats so that it stays accurate at high zoom levels. */
export function translateMatrix(matrix: ArrayLike<number>, [x, y, z]: [number, number, number]): Float32Array {
  const result = new Float32Array(matrix);
  for (let i = 0; i < 4; i++) {
    result[12 + i] = matrix[i] * x + matrix[4 + i] * y + matrix[8 + i] * z + matrix[12 + i];
  }
  return result;
}

function parseColor(color: string): [number, number, number] {
  const context = document.createElement('canvas').getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

/** Draws tracks at their recorded height, which MapLibre's line layers can't, as they always lie on the terrain. */
export class ElevatedTrackLayer implements CustomLayerInterface {
  readonly id = 'elevated-tracks';
  readonly type = 'custom';
  readonly renderingMode = '3d';

  private map!: MapLibreMap;
  private program!: WebGLProgram;
  private vertexArray!: WebGLVertexArrayObject;
  private vertexBuffer!: WebGLBuffer;
  private indexBuffer!: WebGLBuffer;
  private line: ElevatedLine;
  private lineChanged = true;
  private readonly rgb: [number, number, number];

  constructor(tracks: number[][][], private readonly exaggeration: number, color: string, private opacity: number) {
    this.line = buildElevatedLine(tracks, exaggeration);
    this.rgb = parseColor(color);
  }

  setTracks(tracks: number[][][]) {
    this.line = buildElevatedLine(tracks, this.exaggeration);
    this.lineChanged = true;
    this.map?.triggerRepaint();
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.program = this.createProgram(gl);
    this.vertexBuffer = gl.createBuffer();
    this.indexBuffer = gl.createBuffer();
    this.vertexArray = gl.createVertexArray();
    this.lineChanged = true;
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext) {
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vertexArray);
    gl.deleteBuffer(this.vertexBuffer);
    gl.deleteBuffer(this.indexBuffer);
  }

  render(gl: WebGL2RenderingContext, options: CustomRenderMethodInput) {
    const count = this.line.indices.length;
    if (count === 0) return;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vertexArray);
    if (this.lineChanged) {
      // Only here, as MapLibre only expects its bound buffers to change while a layer renders, not in onAdd()
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.line.vertices, gl.DYNAMIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.line.indices, gl.DYNAMIC_DRAW);
      const stride = FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT;
      this.enableAttribute(gl, 'a_position', 3, stride, 0);
      this.enableAttribute(gl, 'a_other_end', 3, stride, 3);
      this.enableAttribute(gl, 'a_side', 1, stride, 6);
      this.lineChanged = false;
    }

    const uniform = (name: string) => gl.getUniformLocation(this.program, name);
    gl.uniformMatrix4fv(uniform('u_matrix'), false, translateMatrix(options.defaultProjectionData.mainMatrix, this.line.origin));
    gl.uniform2f(uniform('u_half_viewport'), gl.drawingBufferWidth / 2, gl.drawingBufferHeight / 2);
    gl.uniform1f(uniform('u_half_width'), LINE_WIDTH / 2 * this.map.getPixelRatio());
    const draw = (opacity: number) => {
      // Colors are premultiplied, as MapLibre's blend function expects
      gl.uniform4f(uniform('u_color'), this.rgb[0] * opacity, this.rgb[1] * opacity, this.rgb[2] * opacity, opacity);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    };

    // First faintly through the terrain, then solid where the terrain doesn't hide it
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    draw(this.opacity * HIDDEN_PART_OPACITY);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS); // Segments overlap at bends, which shouldn't look darker with a low opacity
    draw(this.opacity);

    gl.bindVertexArray(null);
  }

  private enableAttribute(gl: WebGL2RenderingContext, name: string, size: number, stride: number, offset: number) {
    const location = gl.getAttribLocation(this.program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset * Float32Array.BYTES_PER_ELEMENT);
  }

  private createProgram(gl: WebGL2RenderingContext): WebGLProgram {
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]].forEach(([type, source]) => {
      const shader = gl.createShader(type as number)!;
      gl.shaderSource(shader, source as string);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader); // Only marks it, it's deleted along with the program
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Elevated track shader failed: ${gl.getProgramInfoLog(program)}`);
    }
    return program;
  }
}
