import { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap, MercatorCoordinate } from 'maplibre-gl';

const LINE_WIDTH = 4;
const MARKER_SIZE = 16;
const FLOATS_PER_VERTEX = 10;
/** How visible the parts of a track are that lie below the terrain, as GPS heights are often a bit too low */
const HIDDEN_PART_OPACITY = 0.3;

const VERTEX_SHADER = `#version 300 es
uniform mat4 u_matrix;
uniform vec2 u_half_viewport;
uniform float u_half_width;
in vec3 a_position;
in vec3 a_other_end;
in float a_side;
in vec3 a_color;
out vec3 v_color;

void main() {
  v_color = a_color;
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
uniform float u_opacity;
in vec3 v_color;
out vec4 fragColor;

void main() {
  // Colors are premultiplied, as MapLibre's blend function expects
  fragColor = vec4(v_color * u_opacity, u_opacity);
}`;

/** Needs no buffers, as it draws a single point at the origin of the matrix */
const MARKER_VERTEX_SHADER = `#version 300 es
uniform mat4 u_matrix;
uniform float u_size;

void main() {
  gl_Position = u_matrix * vec4(0.0, 0.0, 0.0, 1.0);
  gl_PointSize = u_size;
}`;

/** A white circle with a dark edge, like the marker on the draped tracks */
const MARKER_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
out vec4 fragColor;

void main() {
  float radius = length(gl_PointCoord - 0.5) * 2.0;
  vec3 color = radius < 0.7 ? vec3(1.0) : vec3(0.12, 0.16, 0.22);
  float alpha = 1.0 - smoothstep(0.9, 1.0, radius);
  fragColor = vec4(color * alpha, alpha);
}`;

export interface Track3d {
  /** [lng, lat] or [lng, lat, height in metres] for each point */
  coordinates: number[][];
  /** As #rrggbb */
  color: string;
}

export interface ElevatedLine {
  /** All positions are relative to this mercator coordinate, as 32-bit floats would otherwise only be accurate to a few metres */
  origin: [number, number, number];
  vertices: Float32Array;
  indices: Uint32Array;
}

/** Where a mercator coordinate lies in a viewport in pixels, or null if it's behind the camera. */
export function projectToScreen(matrix: ArrayLike<number>, [x, y, z]: [number, number, number], width: number, height: number): [number, number] | null {
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  if (w <= 0) return null;
  const clipX = (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w;
  const clipY = (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w;
  return [(clipX + 1) / 2 * width, (1 - clipY) / 2 * height];
}

/** Turns tracks of [lng, lat, height] into one quad per segment. The heights are multiplied to match the exaggerated terrain. */
export function buildElevatedLine(tracks: Track3d[], exaggeration: number): ElevatedLine {
  const vertices: number[] = [];
  const indices: number[] = [];
  let origin: [number, number, number] | undefined;

  tracks.forEach(({ coordinates, color }) => {
    const rgb = parseColor(color);
    let previous: [number, number, number] | undefined;
    coordinates.forEach(([lng, lat, height]) => {
      const { x, y, z } = MercatorCoordinate.fromLngLat([lng, lat], height * exaggeration);
      origin ??= [x, y, z];
      const point: [number, number, number] = [x - origin[0], y - origin[1], z - origin[2]];
      if (previous && point.every((value, i) => value === previous![i])) return;

      if (previous) {
        const first = vertices.length / FLOATS_PER_VERTEX;
        // The direction to the other end is opposite at both ends, and so is the meaning of the side
        vertices.push(
          ...previous, ...point, 1, ...rgb,
          ...previous, ...point, -1, ...rgb,
          ...point, ...previous, -1, ...rgb,
          ...point, ...previous, 1, ...rgb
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
  const channel = (start: number) => parseInt(color.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5)];
}

/** Draws tracks at their recorded height, which MapLibre's line layers can't, as they always lie on the terrain. */
export class ElevatedTrackLayer implements CustomLayerInterface {
  readonly id = 'elevated-tracks';
  readonly type = 'custom';
  readonly renderingMode = '3d';

  private map!: MapLibreMap;
  private program!: WebGLProgram;
  private markerProgram!: WebGLProgram;
  private marker: [number, number, number] | null = null;
  private vertexArray!: WebGLVertexArrayObject;
  private vertexBuffer!: WebGLBuffer;
  private indexBuffer!: WebGLBuffer;
  private line: ElevatedLine;
  private lineChanged = true;
  private matrix: ArrayLike<number> | null = null;

  constructor(tracks: Track3d[], private readonly exaggeration: number, private opacity: number) {
    this.line = buildElevatedLine(tracks, exaggeration);
  }

  setTracks(tracks: Track3d[]) {
    this.line = buildElevatedLine(tracks, this.exaggeration);
    this.lineChanged = true;
    this.map?.triggerRepaint();
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.map?.triggerRepaint();
  }

  /**
   * Finds where [lng, lat, height] points were drawn last, in pixels, or null behind the camera. There's
   * nothing to go by before the first frame. Reading the size only once keeps this fast for a whole track.
   */
  createProjector(): ((point: number[]) => [number, number] | null) | null {
    const matrix = this.matrix;
    if (!matrix) return null;
    const { clientWidth, clientHeight } = this.map.getContainer();
    return point => {
      const { x, y, z } = MercatorCoordinate.fromLngLat([point[0], point[1]], point[2] * this.exaggeration);
      return projectToScreen(matrix, [x, y, z], clientWidth, clientHeight);
    };
  }

  /** Highlights a [lng, lat, height] point on the track, or nothing */
  setMarker(point: number[] | null) {
    if (point) {
      const { x, y, z } = MercatorCoordinate.fromLngLat([point[0], point[1]], point[2] * this.exaggeration);
      this.marker = [x, y, z];
    } else {
      this.marker = null;
    }
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.program = this.createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.markerProgram = this.createProgram(gl, MARKER_VERTEX_SHADER, MARKER_FRAGMENT_SHADER);
    this.vertexBuffer = gl.createBuffer();
    this.indexBuffer = gl.createBuffer();
    this.vertexArray = gl.createVertexArray();
    this.lineChanged = true;
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext) {
    gl.deleteProgram(this.program);
    gl.deleteProgram(this.markerProgram);
    gl.deleteVertexArray(this.vertexArray);
    gl.deleteBuffer(this.vertexBuffer);
    gl.deleteBuffer(this.indexBuffer);
  }

  render(gl: WebGL2RenderingContext, options: CustomRenderMethodInput) {
    this.matrix = options.defaultProjectionData.mainMatrix;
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
      this.enableAttribute(gl, 'a_color', 3, stride, 7);
      this.lineChanged = false;
    }

    const uniform = (name: string) => gl.getUniformLocation(this.program, name);
    gl.uniformMatrix4fv(uniform('u_matrix'), false, translateMatrix(options.defaultProjectionData.mainMatrix, this.line.origin));
    gl.uniform2f(uniform('u_half_viewport'), gl.drawingBufferWidth / 2, gl.drawingBufferHeight / 2);
    gl.uniform1f(uniform('u_half_width'), LINE_WIDTH / 2 * this.map.getPixelRatio());
    const draw = (opacity: number) => {
      gl.uniform1f(uniform('u_opacity'), opacity);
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

    if (this.marker) {
      this.drawMarker(gl, options, this.marker);
    }

    gl.bindVertexArray(null);
  }

  private drawMarker(gl: WebGL2RenderingContext, options: CustomRenderMethodInput, marker: [number, number, number]) {
    gl.useProgram(this.markerProgram);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.markerProgram, 'u_matrix'), false, translateMatrix(options.defaultProjectionData.mainMatrix, marker));
    gl.uniform1f(gl.getUniformLocation(this.markerProgram, 'u_size'), MARKER_SIZE * this.map.getPixelRatio());
    // The position stays visible when the terrain is in front of it
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, 1);
  }

  private enableAttribute(gl: WebGL2RenderingContext, name: string, size: number, stride: number, offset: number) {
    const location = gl.getAttribLocation(this.program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset * Float32Array.BYTES_PER_ELEMENT);
  }

  private createProgram(gl: WebGL2RenderingContext, vertexShader: string, fragmentShader: string): WebGLProgram {
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]].forEach(([type, source]) => {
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
