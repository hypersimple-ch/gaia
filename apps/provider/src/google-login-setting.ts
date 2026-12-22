/** The Google login of an espace as the espace confirms it: on or off, and the revision of that state. */
export type GoogleLoginSetting = { google: boolean; revision: number };

/**
 * What the tab Accès shows once its page was read again (#354): what was read, unless the espace has confirmed
 * a later change meanwhile. The revision grows by one with each change, so a read with an older revision than
 * the state shown came late, and does not put the old state back.
 */
export function settingAfterRead(shown: GoogleLoginSetting | undefined, read: GoogleLoginSetting | undefined) {
  return shown && read && read.revision < shown.revision ? shown : read;
}
