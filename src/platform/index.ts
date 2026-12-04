import { browserPlatform } from './browser'
import { desktopPlatform } from './desktop'
import type { Platform } from './types'

export type { KeyValueStorage, PickedFile, Platform, SaveRequest } from './types'

/** The host the app is running in, detected once at start-up. */
export const platform: Platform = '__TAURI_INTERNALS__' in window ? desktopPlatform : browserPlatform
