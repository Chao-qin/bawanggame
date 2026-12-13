import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '../src/app.module.js'
import { FlashService } from '../src/flash/flash.module.js'
import { JavaService } from '../src/java/java.module.js'

const JAR = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x05, 0x06])

/** The slice of ServerResponse the proxy uses; it records what the client would receive. */
function fakeResponse() {
  const state = { status: 0, headers: {} as Record<string, unknown>, body: Buffer.alloc(0), ended: false }
  const res = {
    writeHead(status: number, headers: Record<string, unknown>) { state.status = status; state.headers = headers; return res },
    write(chunk: Uint8Array) { state.body = Buffer.concat([state.body, Buffer.from(chunk)]); return true },
    once() {},
    end() { state.ended = true },
    destroy() { state.ended = true },
  }
  return { res: res as unknown as ServerResponse, state }
}

const request = (range?: string) => ({ headers: range ? { range } : {} }) as IncomingMessage

describe('range requests for resumable downloads', () => {
  let app: Awaited<ReturnType<typeof NestFactory.create>>
  let base = ''
  const saved = { java: process.env['52JAVA_BASE_URL'], flash: process.env.FLASH_HOMES_BASE_URL }

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { logger: false, bodyParser: false })
    await app.listen(0, '127.0.0.1')
    const address = app.getHttpServer().address()
    if (!address || typeof address === 'string') throw new Error('expected app TCP listener')
    base = `http://127.0.0.1:${address.port}`
  })

  afterAll(async () => {
    await app?.close()
    if (saved.java === undefined) delete process.env['52JAVA_BASE_URL']
    else process.env['52JAVA_BASE_URL'] = saved.java
    if (saved.flash === undefined) delete process.env.FLASH_HOMES_BASE_URL
    else process.env.FLASH_HOMES_BASE_URL = saved.flash
  })

  afterEach(() => vi.unstubAllGlobals())

  it('serves a byte range of a static asset and ignores a mismatched If-Range', async () => {
    const ranged = await fetch(`${base}/java/classes.jar`, { headers: { Range: 'bytes=0-3' } })
    expect(ranged.status).toBe(206)
    expect(ranged.headers.get('accept-ranges')).toBe('bytes')
    expect(ranged.headers.get('content-range')).toMatch(/^bytes 0-3\/\d+$/)
    expect(Buffer.from(await ranged.arrayBuffer())).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]))

    const etag = ranged.headers.get('etag')
    expect(etag).toBeTruthy()
    const sameVersion = await fetch(`${base}/java/classes.jar`, { headers: { Range: 'bytes=0-3', 'If-Range': String(etag) } })
    expect(sameVersion.status).toBe(206)
    await sameVersion.body?.cancel()

    const whole = await fetch(`${base}/java/classes.jar`, { headers: { Range: 'bytes=0-3', 'If-Range': '"not-the-etag"' } })
    expect(whole.status).toBe(200)
    expect(whole.headers.get('content-length')).toMatch(/^\d+$/)
    await whole.body?.cancel()
  })

  it('answers 416 for a range beyond the file', async () => {
    const response = await fetch(`${base}/java/classes.jar`, { headers: { Range: 'bytes=999999999-' } })
    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toMatch(/^bytes \*\/\d+$/)
  })

  it('forwards the Range header to the 52java mirror and passes its 206 through', async () => {
    process.env['52JAVA_BASE_URL'] = 'https://java.52emu.cn'
    const calls: Array<{ url: string; headers?: Record<string, string> }> = []
    vi.stubGlobal('fetch', async (url: URL | string, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string> })
      if (String(url).includes('/game.php')) {
        return new Response('<div class="results"><h2>仙剑奇侠传</h2></div><a href="download.php?id=12&amp;xid=3">下载</a>', { status: 200 })
      }
      return new Response(JAR.slice(2), {
        status: 206,
        headers: { 'content-range': 'bytes 2-5/6', 'content-length': '4', 'content-type': 'application/java-archive', etag: '"jar-v1"' },
      })
    })
    const service = new JavaService()
    const { res, state } = fakeResponse()
    await service.download(request('bytes=2-5'), res, '12')

    expect(calls[1]?.headers?.Range).toBe('bytes=2-5')
    expect(state.status).toBe(206)
    expect(state.headers['Content-Range']).toBe('bytes 2-5/6')
    expect(state.headers['Accept-Ranges']).toBe('bytes')
    expect(state.headers.ETag).toBe('"jar-v1"')
    expect(state.body).toEqual(Buffer.from([0x03, 0x04, 0x05, 0x06]))
  })

  it('passes an upstream 416 through instead of turning it into a 502', async () => {
    process.env['52JAVA_BASE_URL'] = 'https://java.52emu.cn'
    vi.stubGlobal('fetch', async (url: URL | string) => {
      if (String(url).includes('/game.php')) {
        return new Response('<div class="results"><h2>Game</h2></div><a href="download.php?id=12&amp;xid=3">下载</a>', { status: 200 })
      }
      return new Response(null, { status: 416, headers: { 'content-range': 'bytes */6' } })
    })
    const service = new JavaService()
    const { res, state } = fakeResponse()
    await service.download(request('bytes=9-'), res, '12')
    expect(state.status).toBe(416)
    expect(state.headers['Content-Range']).toBe('bytes */6')
  })

  it('forwards the Range header to the Flash mirror and passes its 206 through', async () => {
    process.env.FLASH_HOMES_BASE_URL = 'https://flash.example'
    const sha = 'a'.repeat(64)
    const calls: Array<{ url: string; headers?: Record<string, string> }> = []
    vi.stubGlobal('fetch', async (url: URL | string, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string> })
      if (String(url).includes('/flash/ABC-1')) {
        return new Response(`<script>contentSize":"6","propertyID":"sha256","value":"${sha}"</script>`, { status: 200 })
      }
      return new Response(JAR.slice(2), {
        status: 206,
        headers: { 'content-range': 'bytes 2-5/6', 'content-length': '4', 'content-type': 'application/x-shockwave-flash', etag: '"swf-v1"' },
      })
    })
    const service = new FlashService()
    const { res, state } = fakeResponse()
    await service.download(request('bytes=2-5'), res, 'ABC-1')

    expect(calls.some((call) => call.url === `https://swf.flash.homes/${sha}.swf` && call.headers?.Range === 'bytes=2-5')).toBe(true)
    expect(state.status).toBe(206)
    expect(state.headers['Content-Range']).toBe('bytes 2-5/6')
    expect(state.headers.ETag).toBe('"swf-v1"')
    expect(state.body).toEqual(Buffer.from([0x03, 0x04, 0x05, 0x06]))
  })
})
