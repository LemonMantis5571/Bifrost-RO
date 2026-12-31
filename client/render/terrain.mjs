// Draws the baked world: the ground mesh with its lightmaps and every placed model, merged by texture.
import { attribute, buffer, sharedProgram, textureFromRgba } from "./gl.mjs"

/** A fog range that nothing on screen reaches: a map without fog. */
export const NO_FOG = [1e6, 2e6]
/** What is seen past the map's edge where the map has no fog of its own. */
export const SKY_COLOR = [0.62, 0.74, 0.88]

const vertexSource = `#version 300 es
precision highp float;
// Every batch has positions, but not every one has the light and the colours (see draw). A desktop browser draws slowly
// when attribute 0 is the one that comes without a buffer, so the positions are given that number.
layout(location = 0) in vec3 aPosition;
in vec3 aNormal;
in vec2 aUv;
in vec2 aLightUv;
in vec4 aColor;
uniform mat4 uViewProjection;
uniform mat4 uModelMatrix;
out vec2 vUv;
out vec2 vLightUv;
out vec4 vColor;
out vec3 vNormal;
out float vDistance;
void main() {
  vUv = aUv;
  vLightUv = aLightUv;
  vColor = aColor;
  vNormal = mat3(uModelMatrix) * aNormal;
  gl_Position = uViewProjection * uModelMatrix * vec4(aPosition, 1.0);
  vDistance = gl_Position.w;
}`

const fragmentSource = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vLightUv;
in vec4 vColor;
in vec3 vNormal;
in float vDistance;
uniform sampler2D uTexture;
uniform sampler2D uLightmap;
uniform vec3 uSunDirection;
uniform vec3 uDiffuse;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform float uUseLightmap;
uniform float uCutoff;
out vec4 outColor;
void main() {
  vec4 base = texture(uTexture, vUv);
  // The edge of a cut-out (leaves, a fence) is kept one pixel of the screen wide at any distance, and
  // where the screen is drawn with several samples to a pixel that one pixel is partly covered, which
  // rounds the edge off. Without them a pixel is either drawn or not.
  float cover = clamp((base.a - 0.5) / max(fwidth(base.a), 0.0001) + 0.5, 0.0, 1.0);
  if (cover < uCutoff) discard;
  vec3 normal = normalize(vNormal);
  // uSunDirection points from the ground towards the sun, as the map file gives it.
  float facing = max(dot(normal, uSunDirection), 0.0);
  // Light never makes a surface brighter than its own texture: in full sun a texture shows as it was
  // painted, and shade and the baked shadows take away from that. Anything more washes pale ground
  // (Prontera's paving) out to white.
  vec3 light = min(uAmbient + uDiffuse * facing, vec3(1.0));
  vec3 lit = base.rgb * vColor.rgb * light;
  if (uUseLightmap > 0.5) {
    vec4 baked = texture(uLightmap, vLightUv);
    lit = base.rgb * vColor.rgb * min(light * baked.a + baked.rgb * 0.6, vec3(1.0));
  }
  // The fog table's fog, eased in between the near and far distances.
  float fog = smoothstep(uFogRange.x, uFogRange.y, vDistance);
  outColor = vec4(mix(lit, uFogColor, fog), cover);
}`

const identityMatrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

export class WorldMesh {
  #gl
  #program
  #batches = []
  #lightmap
  #fallback
  #samples
  #lightUv
  #color

  constructor(gl) {
    this.#gl = gl
    this.#program = sharedProgram(gl, vertexSource, fragmentSource, "world")
    this.#lightUv = gl.getAttribLocation(this.#program.program, "aLightUv")
    this.#color = gl.getAttribLocation(this.#program.program, "aColor")
    // Whether the screen keeps several samples to a pixel (the browser's antialiasing).
    this.#samples = gl.getParameter(gl.SAMPLES) > 1
    this.#fallback = textureFromRgba(gl, Uint8Array.of(120, 120, 120, 255), 1, 1, { mipmaps: false })
    this.#lightmap = textureFromRgba(gl, Uint8Array.of(255, 255, 255, 255), 1, 1, { mipmaps: false })
    this.lighting = {
      // Towards the sun, from the ground: what a map without a light of its own is lit with.
      sunDirection: [-0.4, 0.8, -0.45], diffuse: [0.7, 0.7, 0.7], ambient: [0.5, 0.5, 0.5],
      // The colour behind the map, and its fog: none until the map's entry in the fog table says otherwise.
      fogColor: SKY_COLOR, fogRange: NO_FOG,
    }
  }

  setLightmap(atlas) {
    const gl = this.#gl
    gl.deleteTexture(this.#lightmap)
    this.#lightmap = textureFromRgba(gl, atlas.rgba, atlas.width, atlas.height, { mipmaps: false, repeat: false })
    this.hasLightmap = true
  }

  // `group` has positions, normals, uvs, lightUvs and colors; `texture` is a WebGL texture (or undefined).
  // Returns the batch; its `texture` may be set to another one later.
  /**
   * @param {any} group
   * @param {any} texture
   * @param {{ lightmapped?: boolean, modelMatrix?: any, update?: any }} [options]
   */
  addBatch(group, texture, { lightmapped, modelMatrix, update } = {}) {
    const gl = this.#gl
    const { program } = this.#program
    const vertexArray = gl.createVertexArray()
    const buffers = []
    gl.bindVertexArray(vertexArray)
    const bind = (name, data, size) => {
      const vbo = buffer(gl, data)
      buffers.push(vbo)
      attribute(gl, gl.getAttribLocation(program, name), vbo, size)
    }
    bind("aPosition", group.positions, 3)
    bind("aNormal", group.normals, 3)
    bind("aUv", group.uvs, 2)
    const count = group.positions.length / 3
    // A model has neither: draw() gives all its corners the same.
    if (group.lightUvs) bind("aLightUv", group.lightUvs, 2)
    if (group.colors) bind("aColor", group.colors, 4)
    gl.bindVertexArray(null)
    const batch = { vertexArray, buffers, texture: texture ?? this.#fallback, count, lightmapped, modelMatrix, update }
    this.#batches.push(batch)
    return batch
  }

  removeBatch(batch) {
    const index = this.#batches.indexOf(batch)
    if (index < 0) return
    this.#batches.splice(index, 1)
    this.#gl.deleteVertexArray(batch.vertexArray)
    for (const vbo of batch.buffers) this.#gl.deleteBuffer(vbo)
  }

  draw(camera, now = 0) {
    const gl = this.#gl
    const { program, uniforms } = this.#program
    gl.useProgram(program)
    gl.uniformMatrix4fv(uniforms.uViewProjection, false, camera.viewProjection)
    const { sunDirection, diffuse, ambient, fogColor, fogRange } = this.lighting
    gl.uniform3fv(uniforms.uSunDirection, sunDirection)
    gl.uniform3fv(uniforms.uDiffuse, diffuse)
    gl.uniform3fv(uniforms.uAmbient, ambient)
    gl.uniform3fv(uniforms.uFogColor, fogColor)
    gl.uniform2fv(uniforms.uFogRange, fogRange)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.#lightmap)
    gl.uniform1i(uniforms.uLightmap, 1)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(uniforms.uTexture, 0)
    gl.uniform1f(uniforms.uCutoff, this.#samples ? 0.02 : 0.5)
    // What a corner has where its batch brings no light or colours of its own.
    gl.vertexAttrib2f(this.#lightUv, 0, 0)
    gl.vertexAttrib4f(this.#color, 1, 1, 1, 1)
    if (this.#samples) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE)
    let usingIdentity = false
    for (const batch of this.#batches) {
      if (batch.update) {
        batch.update(now, batch.modelMatrix)
        gl.uniformMatrix4fv(uniforms.uModelMatrix, false, batch.modelMatrix)
        usingIdentity = false
      } else if (batch.modelMatrix) {
        gl.uniformMatrix4fv(uniforms.uModelMatrix, false, batch.modelMatrix)
        usingIdentity = false
      } else if (!usingIdentity) {
        gl.uniformMatrix4fv(uniforms.uModelMatrix, false, identityMatrix)
        usingIdentity = true
      }
      gl.uniform1f(uniforms.uUseLightmap, batch.lightmapped && this.hasLightmap ? 1 : 0)
      gl.bindTexture(gl.TEXTURE_2D, batch.texture)
      gl.bindVertexArray(batch.vertexArray)
      gl.drawArrays(gl.TRIANGLES, 0, batch.count)
    }
    if (this.#samples) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE)
    gl.bindVertexArray(null)
  }

  dispose() {
    const gl = this.#gl
    for (const batch of this.#batches) {
      gl.deleteVertexArray(batch.vertexArray)
      for (const vbo of batch.buffers ?? []) gl.deleteBuffer(vbo)
    }
    this.#batches = []
    // Every map has a mesh of its own (Scene.enter), so these go with it. The program stays for the next map's.
    gl.deleteTexture(this.#lightmap)
    gl.deleteTexture(this.#fallback)
  }
}
