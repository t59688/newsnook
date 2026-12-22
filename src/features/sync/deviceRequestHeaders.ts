import type { DevicePlatform } from '@newsnook/contracts'

export const DEVICE_HEADER = 'x-newsnook-device'
export const DEVICE_NAME_HEADER = 'x-newsnook-device-name'
export const DEVICE_PLATFORM_HEADER = 'x-newsnook-device-platform'
export const APP_VERSION_HEADER = 'x-newsnook-app-version'

export interface DeviceIdentity {
  deviceId: string
  deviceName?: string
  platform?: DevicePlatform
  appVersion?: string
}

function headerDisplayValue(value?: string): string | undefined {
  const trimmed = value?.trim()
  return trimmed && /^[\x20-\x7e]+$/.test(trimmed) ? trimmed : undefined
}

/** Name is optional metadata. Display names still travel unchanged in the sync JSON body. */
export function deviceRequestHeaders(device: DeviceIdentity, deviceId = device.deviceId): Record<string, string> {
  const headers: Record<string, string> = { [DEVICE_HEADER]: deviceId }
  const name = headerDisplayValue(device.deviceName)
  const appVersion = headerDisplayValue(device.appVersion)
  if (name) headers[DEVICE_NAME_HEADER] = name
  if (device.platform) headers[DEVICE_PLATFORM_HEADER] = device.platform
  if (appVersion) headers[APP_VERSION_HEADER] = appVersion
  return headers
}
