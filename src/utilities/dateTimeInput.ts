/** datetime-local deals in wall-clock minutes, while Payload stores UTC instants. */
export function inputTime(instant: string | Date | null | undefined): string {
  if (!instant) return ''
  const date = new Date(instant)
  if (!Number.isFinite(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function storedTime(value: string, original?: string | null): string | null {
  if (!value) return null
  // Preserve seconds and the original offset in the repeated hour when DST ends.
  if (original && inputTime(original) === value) return original
  const date = new Date(value)
  if (inputTime(date) !== value) throw new Error('This time does not exist in your time zone. Choose another time.')
  return date.toISOString()
}
