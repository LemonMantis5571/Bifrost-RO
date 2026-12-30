// WebGL2 helpers: shader programs, textures and a small texture cache keyed by asset path.

export function createProgram(gl, vertexSource, fragmentSource, name = "program") {
  const compile = (type, source) => {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`${name}: ${gl.getShaderInfoLog(shader)}`)
    }
    return shader
  }
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(program)}`)
  const uniforms = {}
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const info = gl.getActiveUniform(program, i)
    uniforms[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(program, info.name)
  }
  return { program, uniforms }
}

// How much sharper a texture seen at a slant may be made (the ground stretching away from the camera):
// the graphics card's limit, or this, whichever is less. Asked of each context once.
const wantedAnisotropy = 8
const anisotropy = new WeakMap()
function anisotropyOf(gl) {
  if (!anisotropy.has(gl)) {
    const extension = gl.getExtension("EXT_texture_filter_anisotropic")
    anisotropy.set(gl, extension
      ? { parameter: extension.TEXTURE_MAX_ANISOTROPY_EXT, amount: Math.min(wantedAnisotropy, gl.getParameter(extension.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1) }
      : undefined)
  }
  return anisotropy.get(gl)
}

/** A context that was lost and restored has to be asked for its extensions again. */
export function forgetContext(gl) {
  anisotropy.delete(gl)
}

/**
 * A texture from straight RGBA bytes. With `mipmaps` (the default) it gets smaller copies of itself and
 * anisotropic filtering, so it neither shimmers when far away nor blurs when seen at a slant; WebGL2 makes
 * those copies for a texture of any size. `nearest` keeps single pixels square. `maxLevel` stops at that
 * many halvings: an atlas of separate pictures must not be shrunk until its pictures run into each other.
 */
export function textureFromRgba(gl, rgba, width, height, { mipmaps = true, nearest = false, repeat = true, maxLevel } = {}) {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
  const smooth = mipmaps && !nearest
  if (smooth) {
    gl.generateMipmap(gl.TEXTURE_2D)
    if (maxLevel !== undefined) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, maxLevel)
    const sharper = anisotropyOf(gl)
    if (sharper && sharper.amount > 1) gl.texParameterf(gl.TEXTURE_2D, sharper.parameter, sharper.amount)
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : smooth ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR)
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
  return texture
}

/** An off-screen picture to draw into and then use as a texture: { framebuffer, texture, width, height }. */
export function createTarget(gl, width, height) {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const framebuffer = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return { framebuffer, texture, width, height }
}

export function buffer(gl, data, target = gl.ARRAY_BUFFER) {
  const handle = gl.createBuffer()
  gl.bindBuffer(target, handle)
  gl.bufferData(target, data, gl.STATIC_DRAW)
  return handle
}

export function attribute(gl, location, handle, size) {
  gl.bindBuffer(gl.ARRAY_BUFFER, handle)
  gl.enableVertexAttribArray(location)
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0)
}
