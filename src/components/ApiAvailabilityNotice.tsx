import type { ApiAvailabilityStatus } from '../apiAvailability'

export default function ApiAvailabilityNotice({ status }: { status: ApiAvailabilityStatus }) {
  const message = status === 'available'
    ? 'Optional API available. This tool sends the selected file to the configured conversion service.'
    : status === 'checking'
      ? 'Requires optional API. Checking the configured service…'
      : status === 'unconfigured'
        ? 'Requires optional API. Set VITE_CONVERSION_API_URL to enable this server-assisted tool.'
        : 'API offline. This server-assisted tool is unavailable; browser-local tools continue to work.'

  return (
    <p
      className="api-availability-notice"
      role="status"
      style={{ margin: '0 0 14px', padding: '10px 12px', borderRadius: 8, background: '#6c63ff18', lineHeight: 1.5 }}
    >
      {message}
    </p>
  )
}
