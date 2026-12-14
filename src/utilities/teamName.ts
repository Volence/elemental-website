/** The flagship is itself named ELMT. Other internal teams get one org prefix. */
export function withOrgPrefix(name: string): string {
  const suffix = name.trim().replace(/^(?:ELMT(?:\s+|$))+/i, '')
  return suffix ? `ELMT ${suffix}` : 'ELMT'
}

/** Older matches already have the doubled prefix stored in their titles. */
export function cleanMatchTitle(title: string): string {
  return title.replace(/\bELMT(?:\s+ELMT)+\b/gi, 'ELMT')
}
