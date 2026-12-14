export const OPEN_ROLES = [
  { label: 'Tank', value: 'tank' },
  { label: 'Flex DPS', value: 'flex_dps' },
  { label: 'Hitscan DPS', value: 'hitscan_dps' },
  { label: 'Flex Support', value: 'flex_support' },
  { label: 'Main Support', value: 'main_support' },
]

export function roleLabel(role: string) {
  return OPEN_ROLES.find(r => r.value === role)?.label ?? role
}
