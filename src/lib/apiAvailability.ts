import { useEffect, useSyncExternalStore } from 'react'

export type ApiAvailabilityStatus = 'unconfigured' | 'checking' | 'available' | 'offline'

export const API_BASE = (import.meta.env.VITE_CONVERSION_API_URL || '').trim().replace(/\/+$/, '')
export const API_CONFIGURED = API_BASE.length > 0

let status: ApiAvailabilityStatus = !API_CONFIGURED
  ? 'unconfigured'
  : typeof navigator !== 'undefined' && !navigator.onLine
    ? 'offline'
    : 'checking'
let probeComplete = false
let probePromise: Promise<boolean> | null = null
let monitoringStarted = false
const listeners = new Set<() => void>()

function publish(nextStatus: ApiAvailabilityStatus) {
  if (status === nextStatus) return
  status = nextStatus
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return status
}

export function useApiAvailability() {
  const apiStatus = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  useEffect(() => {
    startApiAvailabilityMonitoring()
  }, [])
  return {
    apiStatus,
    apiAvailable: apiStatus === 'available',
  }
}

export function startApiAvailabilityMonitoring() {
  if (monitoringStarted || typeof window === 'undefined') return
  monitoringStarted = true
  window.addEventListener('offline', () => {
    probeComplete = false
    publish(API_CONFIGURED ? 'offline' : 'unconfigured')
  })
  window.addEventListener('online', () => {
    if (!API_CONFIGURED) return
    probeComplete = false
    publish('checking')
    void probeApiAvailability()
  })
  if (API_CONFIGURED) void probeApiAvailability()
}

export function probeApiAvailability(): Promise<boolean> {
  if (!API_CONFIGURED) {
    publish('unconfigured')
    return Promise.resolve(false)
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    publish('offline')
    return Promise.resolve(false)
  }
  if (status === 'available') return Promise.resolve(true)
  if (probeComplete) return Promise.resolve(false)
  if (probePromise) return probePromise

  publish('checking')
  probePromise = (async () => {
    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 2500)
    try {
      const response = await fetch(`${API_BASE}/health`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      })
      const payload = response.ok ? await response.json() : null
      const available = (typeof navigator === 'undefined' || navigator.onLine) && payload?.status === 'ok'
      probeComplete = true
      publish(available ? 'available' : 'offline')
      return available
    } catch {
      probeComplete = true
      publish('offline')
      return false
    } finally {
      window.clearTimeout(timeoutId)
      probePromise = null
    }
  })()
  return probePromise
}

export function markApiUnavailable() {
  probeComplete = true
  publish(API_CONFIGURED ? 'offline' : 'unconfigured')
}

export async function ensureApiAvailable() {
  if (!API_CONFIGURED) {
    publish('unconfigured')
    throw new Error('This tool requires the optional conversion API. Configure VITE_CONVERSION_API_URL to enable it.')
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    markApiUnavailable()
    throw new Error('The optional conversion API is offline. Browser-local tools remain available.')
  }

  const available = status === 'available'
    ? true
    : probeComplete ? false : await probeApiAvailability()
  if (!available) {
    throw new Error('The optional conversion API is offline or unreachable. Browser-local tools remain available.')
  }
}
