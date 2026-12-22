import assert from 'node:assert/strict'
import test from 'node:test'
import { listDevices } from '../src/features/sync/devices'
import { createHttpSyncTransport, DEVICE_NAME_HEADER, DEVICE_PLATFORM_HEADER, SyncTransportError, type CloudFetch } from '../src/features/sync/transport'

const deviceId = 'd07acdfc-2343-4955-a59f-22e2601a0e8a'
const base = 'https://newsnook.example'
const identity = { deviceId, deviceName: 'Windows 浏览器 🌙', platform: 'web' as const, appVersion: '1.9.6-beta.1' }
const fixture = (requests: Request[]): CloudFetch => async (path, init) => {
  const request = new Request(base + path, { method: init?.method, headers: init?.headers,
    body: init?.body ? JSON.stringify(init.body) : undefined })
  requests.push(request)
  return Response.json({ devices: [] })
}

test('sync accepts localized web names without losing the display name in the JSON payload', async () => {
  const requests: Request[] = []
  const transport = createHttpSyncTransport({ identity: () => identity, fetchCloud: fixture(requests) })
  await transport.bootstrap()
  await transport.pull(0)
  await transport.push([])
  assert.equal(requests.length, 3)
  for (const request of requests) {
    assert.equal(request.headers.has(DEVICE_NAME_HEADER), false)
    assert.equal(request.headers.get(DEVICE_PLATFORM_HEADER), 'web')
  }
  assert.equal((await requests[2].json()).deviceName, identity.deviceName)
})

test('device listing works with the same localized browser identity and ASCII models still pass through', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } })
  try {
    const requests: Request[] = []
    const fetchCloud = fixture(requests)
    assert.deepEqual(await listDevices(fetchCloud, deviceId), [])
    assert.equal(requests[0].headers.has(DEVICE_NAME_HEADER), false)
    const transport = createHttpSyncTransport({ identity: () => ({ ...identity, deviceName: 'Pixel 8' }), fetchCloud })
    await transport.bootstrap()
    assert.equal(requests[1].headers.get(DEVICE_NAME_HEADER), 'Pixel 8')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor)
    else Reflect.deleteProperty(globalThis, 'navigator')
  }
})

test('locally invalid request headers are not diagnosed as a network failure', async () => {
  const requests: Request[] = []
  const transport = createHttpSyncTransport({ identity: () => ({ ...identity, deviceId: 'bad\nheader' }), fetchCloud: fixture(requests) })
  await assert.rejects(transport.bootstrap(), (error: unknown) =>
    error instanceof SyncTransportError && error.code === 'REQUEST_INVALID' && !error.retryable)
  assert.equal(requests.length, 0)
})

test('actual fetch rejections stay retryable network errors', async () => {
  const transport = createHttpSyncTransport({ identity: () => identity, fetchCloud: async () => { throw new TypeError('Failed to fetch') } })
  await assert.rejects(transport.bootstrap(), (error: unknown) =>
    error instanceof SyncTransportError && error.code === 'NETWORK_ERROR' && error.retryable)
})
