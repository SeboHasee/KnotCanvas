import { en, type MessageKey } from './en.ts'

export type { MessageKey }
export type Messages = Record<MessageKey, string>
export type Params = Record<string, string | number>

const locales: Record<string, Partial<Messages>> = { en }
let active = 'en'

/** Register a translation. Keys missing from it fall back to English. */
export function registerLocale(locale: string, messages: Partial<Messages>): void {
  locales[locale] = messages
}

/** Select a registered locale; unknown locales are rejected and leave the current one active. */
export function setLocale(locale: string): boolean {
  if (!Object.hasOwn(locales, locale)) return false
  active = locale
  return true
}

export function getLocale(): string {
  return active
}

/** Translate a key, replacing `{name}` placeholders with the given parameters. */
export function t(key: MessageKey, params?: Params): string {
  const template = locales[active]?.[key] ?? en[key]
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match)
}
