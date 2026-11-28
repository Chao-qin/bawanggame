import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('./bld/micro3d.js', import.meta.url), 'utf8')
const U = 'ru/woesss/j2me/micro3d/Utils.'
const GL = 'android/opengl/GLES20.'

function load() {
  const calls = []
  const gl = new Proxy({}, {
    get(target, name) {
      if (name in target) return target[name]
      if (typeof name === 'string' && /^[A-Z_0-9]+$/.test(name)) return name
      return (...args) => { calls.push([name, ...args]); return {} }
    },
  })
  const ctxCalls = []
  const ctx2d = new Proxy({ canvas: { width: 240, height: 320 } }, {
    get(target, name) {
      if (name in target) return target[name]
      return (...args) => { ctxCalls.push([name, ...args]) }
    },
  })
  const heap = new Map()
  let next = 1
  const i32 = new Int32Array(1)
  const sandbox = {
    Native: {},
    config: {},
    aliasedI32: i32,
    aliasedF32: new Float32Array(i32.buffer),
    document: { createElement: () => ({ getContext: () => gl }) },
    NativeMap: { get: () => ({ getGraphicsContext: () => ctx2d }) },
    J2ME: {
      getArrayFromAddr: (addr) => heap.get(addr),
      fromStringAddr: (addr) => heap.get(addr),
      newString: (s) => s,
    },
  }
  vm.runInNewContext(source, sandbox)
  const put = (value) => { heap.set(next, value); return next++ }
  const bits = (f) => { sandbox.aliasedF32[0] = f; return sandbox.aliasedI32[0] }
  return { Native: sandbox.Native, calls, ctxCalls, put, bits }
}

function bone(len, parent, m) {
  const b = new Uint8Array(56)
  const v = new DataView(b.buffer)
  v.setInt32(0, len, true)
  v.setInt32(4, parent, true)
  m.forEach((x, i) => v.setFloat32(8 + i * 4, x, true))
  return b
}

test('transform0 chains bones and actions and keeps normal length like the upstream JNI code', () => {
  const { Native, put } = load()
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
  const shift = [1, 0, 0, 10, 0, 1, 0, 20, 0, 0, 1, 30]
  const bones = new Uint8Array(112)
  bones.set(bone(1, -1, shift), 0)
  bones.set(bone(1, 0, identity), 56)
  const sv = new Float32Array([1, 2, 3, 4, 5, 6])
  const dv = new Float32Array(6)
  const sn = new Float32Array([0, 0, 4096, 0, 4096, 0])
  const dn = new Float32Array(6)
  // action for bone 0: scale x by 2
  const act = new Float32Array([2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])
  Native[U + 'transform0.([F[F[F[F[B[F)V'](0, put(sv), put(dv), put(sn), put(dn), put(bones), put(act))
  assert.deepEqual([...dv], [12, 22, 33, 18, 25, 36])
  assert.deepEqual([...dn], [0, 0, 4096, 0, 4096, 0])
})

test('transform0 accepts missing normals and actions', () => {
  const { Native, put } = load()
  const bones = bone(2, -1, [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 5])
  const dv = new Float32Array(6)
  Native[U + 'transform0.([F[F[F[F[B[F)V'](0, put(new Float32Array([1, 0, 0, 0, 1, 0])), put(dv), 0, 0, put(bones), 0)
  assert.deepEqual([...dv], [0, 1, 5, -1, 0, 5])
})

test('fill0 gathers vertices by index from the start of the buffer', () => {
  const { Native, put } = load()
  const dst = new Float32Array(9)
  const src = new Float32Array([0, 1, 2, 10, 11, 12, 20, 21, 22])
  Native[U + 'fill0.([F[F[I)V'](0, put(dst), put(src), put(new Int32Array([2, 0, 1])))
  assert.deepEqual([...dst], [20, 21, 22, 0, 1, 2, 10, 11, 12])
})

test('shader assets are the JL-Mod GLSL ES sources with a 3x3 normal matrix', () => {
  const { Native, put } = load()
  const asset = (name) => Native[U + 'asset.(Ljava/lang/String;)Ljava/lang/String;'](0, put(name))
  for (const name of ['color', 'tex']) {
    assert.match(asset(`shaders/${name}.vsh`), /uniform mat3 uNormalMatrix;/)
    assert.match(asset(`shaders/${name}.fsh`), /vNormal\.xy \/ 128\.0 \+ 32\.0/)
  }
  assert.match(asset('shaders/tex.fsh'), /color\.a < 0\.5/)
  assert.match(asset('shaders/sprite.vsh'), /aColorData \/ uTexSize/)
  assert.equal(asset('shaders/missing.vsh'), '')
})

test('uniformMatrix3fv0 and texImage2D0 pass the requested slices to WebGL', () => {
  const { Native, calls, put } = load()
  const loc = Native[GL + 'glGetUniformLocation.(ILjava/lang/String;)I'](0, 0, put('u'))
  const m = new Float32Array(12).map((_, i) => i)
  Native[GL + 'uniformMatrix3fv0.(II[FI)V'](0, loc, 1, put(m), 0)
  const u = calls.find((c) => c[0] === 'uniformMatrix3fv')
  assert.deepEqual([...u[3]], [0, 1, 2, 3, 4, 5, 6, 7, 8])

  const raster = new Uint8Array(2 * 2 * 4 + 4).map((_, i) => i)
  Native[GL + 'texImage2D0.(IIIIIIILjava/lang/Object;I)V'](0, 3553, 0, 6408, 2, 2, 6408, 5121, put(raster), 4)
  const t = calls.find((c) => c[0] === 'texImage2D')
  assert.deepEqual(t.slice(1, 9), [3553, 0, 6408, 2, 2, 0, 6408, 5121])
  assert.equal(t[9].length, 16)
  assert.equal(t[9][0], 4)
})

test('glVertexAttrib*f decode float bits and skip inactive attributes', () => {
  const { Native, calls, bits } = load()
  Native[GL + 'glVertexAttrib3f.(IFFF)V'](0, 2, bits(1), bits(0.5), bits(16))
  Native[GL + 'glVertexAttrib2f.(IFF)V'](0, -1, bits(1), bits(1))
  assert.deepEqual(calls.filter((c) => c[0].startsWith('vertexAttrib')), [['vertexAttrib3f', 2, 1, 0.5, 16]])
})

test('clearGraphics clears only the 3D clip rectangle', () => {
  const { Native, ctxCalls } = load()
  Native[U + 'clearGraphics.(Ljavax/microedition/lcdui/Graphics;IIII)V'](0, 1, 16, 40, 208, 200)
  assert.deepEqual(ctxCalls.find((c) => c[0] === 'clearRect'), ['clearRect', 16, 40, 208, 200])
})

test('BMP decoding moved to Java: the old BitmapFactory natives are gone', () => {
  const { Native } = load()
  assert.equal(Native['android/graphics/BitmapFactory.decode0.([BII)I'], undefined)
  assert.equal(Native['com/mascotcapsule/micro3d/v3/Utils.asset.(Ljava/lang/String;)Ljava/lang/String;'], undefined)
})
