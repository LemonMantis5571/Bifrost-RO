// The light of skill effects spilling over what is around them.
//
// The picture is remembered before the effects are drawn and again after. What became brighter in
// between is the light the effects added, already cut off by whatever stands in front of them. That
// light is made small, blurred and added back over the picture, so a flame lights up the air round it.
//
// The glow is Bifrost's own; the original client draws none. It therefore only takes the room a picture has left
// up to white: on the light ground of a desert or of Prontera, adding all of it to a Storm Gust, which is dozens of
// bright layers by itself, left nothing to see but white.
import { createProgram, createTarget } from "./gl.mjs"

// One triangle that covers the whole picture, without any vertex data.
const vertexSource = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vUv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`

// The light added between the two pictures, sixteen pixels of the screen to one of the small picture.
const gatherSource = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uBefore;
uniform sampler2D uAfter;
uniform vec2 uPixel;
out vec4 outColor;
vec3 added(vec2 uv) {
  return max(texture(uAfter, uv).rgb - texture(uBefore, uv).rgb, 0.0);
}
void main() {
  vec3 sum = added(vUv + uPixel * vec2(-1.0, -1.0)) + added(vUv + uPixel * vec2(1.0, -1.0))
    + added(vUv + uPixel * vec2(-1.0, 1.0)) + added(vUv + uPixel * vec2(1.0, 1.0));
  outColor = vec4(sum * 0.25, 1.0);
}`

// A bell-shaped blur along one direction: nine pixels read as five, between pixel centres.
const blurSource = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec3 sum = texture(uSource, vUv).rgb * 0.227027;
  sum += (texture(uSource, vUv + uStep * 1.384615).rgb + texture(uSource, vUv - uStep * 1.384615).rgb) * 0.316216;
  sum += (texture(uSource, vUv + uStep * 3.230769).rgb + texture(uSource, vUv - uStep * 3.230769).rgb) * 0.070270;
  outColor = vec4(sum, 1.0);
}`

const addSource = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform float uStrength;
out vec4 outColor;
void main() {
  outColor = vec4(texture(uSource, vUv).rgb * uStrength, 1.0);
}`

// The small picture is a quarter of the screen each way.
const shrink = 4
const blurRounds = 2

// A texture the screen can be copied into. The screen has no opacity of its own, and a copy may only
// take what its source has, so this one has none either.
function screenCopy(gl, width, height) {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return texture
}

export class Glow {
  #gl
  #gather
  #blur
  #add
  #vertexArray
  #width = 0
  #height = 0
  #before
  #after
  #small = []

  constructor(gl) {
    this.#gl = gl
    this.#gather = createProgram(gl, vertexSource, gatherSource, "glow gather")
    this.#blur = createProgram(gl, vertexSource, blurSource, "glow blur")
    this.#add = createProgram(gl, vertexSource, addSource, "glow add")
    this.#vertexArray = gl.createVertexArray()
  }

  #fit(width, height) {
    if (width === this.#width && height === this.#height) return
    const gl = this.#gl
    for (const texture of [this.#before, this.#after]) if (texture) gl.deleteTexture(texture)
    for (const target of this.#small) {
      gl.deleteFramebuffer(target.framebuffer)
      gl.deleteTexture(target.texture)
    }
    this.#width = width
    this.#height = height
    this.#before = screenCopy(gl, width, height)
    this.#after = screenCopy(gl, width, height)
    const small = [Math.max(1, Math.ceil(width / shrink)), Math.max(1, Math.ceil(height / shrink))]
    this.#small = [createTarget(gl, ...small), createTarget(gl, ...small)]
  }

  #copyScreen(texture) {
    const gl = this.#gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, this.#width, this.#height)
  }

  // Remembers the picture as it is; call it just before drawing what is to glow.
  begin(width, height) {
    this.#fit(width, height)
    this.#copyScreen(this.#before)
  }

  // Adds the glow of everything drawn since begin().
  end(strength = 0.55) {
    const gl = this.#gl
    this.#copyScreen(this.#after)
    const [first, second] = this.#small
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(this.#vertexArray)
    const pass = (program, target, source, set) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null)
      gl.viewport(0, 0, target ? target.width : this.#width, target ? target.height : this.#height)
      gl.useProgram(program.program)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, source)
      set(program.uniforms)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    pass(this.#gather, first, this.#before, uniforms => {
      gl.uniform1i(uniforms.uBefore, 0)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.#after)
      gl.uniform1i(uniforms.uAfter, 1)
      gl.uniform2f(uniforms.uPixel, 1 / this.#width, 1 / this.#height)
    })
    for (let round = 0; round < blurRounds; round++) {
      pass(this.#blur, second, first.texture, uniforms => {
        gl.uniform1i(uniforms.uSource, 0)
        gl.uniform2f(uniforms.uStep, 1 / first.width, 0)
      })
      pass(this.#blur, first, second.texture, uniforms => {
        gl.uniform1i(uniforms.uSource, 0)
        gl.uniform2f(uniforms.uStep, 0, 1 / first.height)
      })
    }
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE)
    pass(this.#add, undefined, first.texture, uniforms => {
      gl.uniform1i(uniforms.uSource, 0)
      gl.uniform1f(uniforms.uStrength, strength)
    })
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindVertexArray(null)
  }
}
