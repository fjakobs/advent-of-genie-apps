// Pronunciation through the browser's speech synthesis, only when a matching voice exists.

const LANG_TAGS: Record<string, string[]> = {
  en: ['en'], nl: ['nl'], de: ['de'], fr: ['fr'], es: ['es'], it: ['it'], pt: ['pt'], el: ['el'], sv: ['sv'], da: ['da'],
  nb: ['nb', 'no'], fi: ['fi'], pl: ['pl'], cs: ['cs'], ru: ['ru'], uk: ['uk'], tr: ['tr'], ar: ['ar'], he: ['he'], zh: ['zh'],
  ja: ['ja'], ko: ['ko'], hi: ['hi'], la: ['la'],
};

function voiceFor(lang: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const tags = LANG_TAGS[lang.split('-')[0] ?? lang];
  if (!tags) return null;
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => tags.some((t) => v.lang.toLowerCase().startsWith(t))) ?? null;
}

export function canSpeak(lang: string): boolean {
  return voiceFor(lang) !== null;
}

export function speak(text: string, lang: string): void {
  const voice = voiceFor(lang);
  if (!voice) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\([^)]*\)/g, ''));
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 0.9;
  window.speechSynthesis.speak(u);
}

/** Voices load asynchronously in some browsers. */
export function onVoicesReady(cb: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => undefined;
  window.speechSynthesis.addEventListener('voiceschanged', cb);
  return () => window.speechSynthesis.removeEventListener('voiceschanged', cb);
}
