export const navigation = ['Office', 'Agents', 'Chat', 'Usage', 'Task Board', 'Calendar', 'Activity', 'Memory', 'Folders', 'Logs', 'Settings'] as const
export type Page = typeof navigation[number]

// Temporarily hidden from the menu; their routes (and APIs) still work.
const hiddenFromMenu: readonly Page[] = ['Usage', 'Task Board', 'Calendar', 'Activity', 'Folders', 'Logs']
export const menu = navigation.filter((page) => !hiddenFromMenu.includes(page))

/** The page shown when the address names no page (or an unknown one). */
export const HOME: Page = 'Office'

export function pageSlug(page: Page): string {
  return page.toLowerCase().replace(/\s+/g, '-')
}

export function pageFromHash(hash: string): Page {
  const slug = hash.replace(/^#\/?/, '').split('/')[0].toLowerCase()
  if (slug === 'knowledge') return 'Memory'
  // The Dashboard's statistics now live in the Office HUD and panel.
  if (slug === 'dashboard') return 'Office'
  return navigation.find((page) => pageSlug(page) === slug) ?? HOME
}
