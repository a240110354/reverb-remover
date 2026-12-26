// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // Chrome
  skipLink: "Skip to the tool",
  navMenuLabel: "Menu",
  navClose: "Close menu",

  // Dereverb tool
  toolRegionLabel: "Reverb remover",
  dropTitle: "Drop your recording here",
  dropHint: "MP3, WAV, M4A, FLAC or OGG. It stays on your device — nothing is uploaded.",
  chooseLabel: "Choose an audio file",
  chooseAgainLabel: "Choose a different file",
  idleHint: "Choose an audio file to begin. Nothing is uploaded — the cleaning runs in your browser.",
  errorNoFile: "Choose an audio file to begin — MP3, WAV, M4A, FLAC or OGG.",
  errorNotAudio: "{name} is not an audio file — pick an MP3, WAV, M4A, FLAC or OGG recording.",
  errorDecode: "Could not read {name} as audio. The file may be damaged or in a format this browser can't decode — try exporting it as WAV or MP3 and choose it again.",
  errorWorklet: "This browser can't run the cleaning engine (AudioWorklet is missing). A current Chrome, Edge, Firefox or Safari will run it.",
  strengthLabel: "Strength",
  strengthHint: "50 is the balanced default. Higher pulls out more room; too high thins the voice.",
  primaryNotReady: "Choose an audio file first",
  primaryReady: "Remove reverb",
  primaryWorking: "Removing reverb…",
  stageDecode: "Decoding {name}",
  stageAnalyze: "Reading the room's decay",
  stageDraw: "Drawing the comparison",
  progressLabel: "Cleaning progress",
  legendWet: "Original — with room echo",
  legendDry: "After removal",
  waveRegionLabel: "Waveform comparison. Click the waveform to move the playhead.",
  outputDone: "Strength {strength} — {duration} cleaned in your browser, nothing uploaded.",
  playLabel: "Play",
  pauseLabel: "Pause",
  abLabel: "Compare",
  abA: "A: Original",
  abB: "B: De-reverbed",
  abHint: "Switch while it plays — the same second, with and without the room.",
  downloadWav: "Download WAV",
  downloadMp3: "Download MP3",
  downloadRendering: "Rendering WAV…",
  downloadEncoding: "Encoding MP3…",
  errorExport: "The export stopped before it finished — nothing was downloaded. Your file and settings are still here: press the download again to retry.",
  fileReady: "{name} — {duration}, {rate} kHz {channels}",

  // Contact form
  contactEmailLabel: "Your email",
  contactEmailPlaceholder: "you@example.com",
  contactMessageLabel: "Message",
  contactMessagePlaceholder: "What happened, and which file or page is it about?",
  contactSend: "Send message",
  contactSending: "Sending…",
  contactOk: "Thanks — your message is stored. We reply to {email}.",
  contactError: "Something went wrong storing your message — please try again.",
  contactStatusIdle: "",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}

export const supportWords={name:'Your name',email:'Your email',message:'Your message',send:'Send message',busy:'Sending…',sent:'Message sent. Look for a reply by email.',failed:'Your message was not saved. Please try again.',tool:'Open Reverb Remover',questions:'Common questions',free:'Free',price:'$0',closed:'Paid plans are not available for purchase.',hint:'For audio problems, include your browser, file format and what you heard.'};
