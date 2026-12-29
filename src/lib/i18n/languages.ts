export const SARVAM_STUDY_LANGUAGES = [
  'en-IN',
  'hi-IN',
  'te-IN',
  'ta-IN',
  'kn-IN',
  'ml-IN',
  'bn-IN',
  'gu-IN',
  'mr-IN',
  'pa-IN',
  'od-IN',
  'mixed-te-en',
] as const;

export type StudyLanguage = (typeof SARVAM_STUDY_LANGUAGES)[number];

export type SarvamTtsLanguageCode = Exclude<StudyLanguage, 'mixed-te-en'>;

export interface StudyLanguageOption {
  id: StudyLanguage;
  label: string;
  nativeLabel: string;
  sarvamTtsCode: SarvamTtsLanguageCode;
  sarvamSttCode: string;
  speechRecLang: string;
  defaultSpeaker: string;
}

export const STUDY_LANGUAGE_OPTIONS: readonly StudyLanguageOption[] = [
  { id: 'en-IN', label: 'English (India)', nativeLabel: 'English', sarvamTtsCode: 'en-IN', sarvamSttCode: 'en-IN', speechRecLang: 'en-IN', defaultSpeaker: 'priya' },
  { id: 'hi-IN', label: 'Hindi', nativeLabel: 'हिन्दी', sarvamTtsCode: 'hi-IN', sarvamSttCode: 'hi-IN', speechRecLang: 'hi-IN', defaultSpeaker: 'shubh' },
  { id: 'te-IN', label: 'Telugu', nativeLabel: 'తెలుగు', sarvamTtsCode: 'te-IN', sarvamSttCode: 'te-IN', speechRecLang: 'te-IN', defaultSpeaker: 'kavya' },
  { id: 'ta-IN', label: 'Tamil', nativeLabel: 'தமிழ்', sarvamTtsCode: 'ta-IN', sarvamSttCode: 'ta-IN', speechRecLang: 'ta-IN', defaultSpeaker: 'kavya' },
  { id: 'kn-IN', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', sarvamTtsCode: 'kn-IN', sarvamSttCode: 'kn-IN', speechRecLang: 'kn-IN', defaultSpeaker: 'kavya' },
  { id: 'ml-IN', label: 'Malayalam', nativeLabel: 'മലയാളം', sarvamTtsCode: 'ml-IN', sarvamSttCode: 'ml-IN', speechRecLang: 'ml-IN', defaultSpeaker: 'kavya' },
  { id: 'bn-IN', label: 'Bengali', nativeLabel: 'বাংলা', sarvamTtsCode: 'bn-IN', sarvamSttCode: 'bn-IN', speechRecLang: 'bn-IN', defaultSpeaker: 'priya' },
  { id: 'gu-IN', label: 'Gujarati', nativeLabel: 'ગુજરાતી', sarvamTtsCode: 'gu-IN', sarvamSttCode: 'gu-IN', speechRecLang: 'gu-IN', defaultSpeaker: 'priya' },
  { id: 'mr-IN', label: 'Marathi', nativeLabel: 'मराठी', sarvamTtsCode: 'mr-IN', sarvamSttCode: 'mr-IN', speechRecLang: 'mr-IN', defaultSpeaker: 'ritu' },
  { id: 'pa-IN', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ', sarvamTtsCode: 'pa-IN', sarvamSttCode: 'pa-IN', speechRecLang: 'pa-IN', defaultSpeaker: 'simran' },
  { id: 'od-IN', label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ', sarvamTtsCode: 'od-IN', sarvamSttCode: 'od-IN', speechRecLang: 'or-IN', defaultSpeaker: 'priya' },
  { id: 'mixed-te-en', label: 'Mixed Telugu-English', nativeLabel: 'Tenglish', sarvamTtsCode: 'te-IN', sarvamSttCode: 'te-IN', speechRecLang: 'en-IN', defaultSpeaker: 'kavya' },
] as const;

export function getStudyLanguageMeta(lang?: string): StudyLanguageOption {
  const found = STUDY_LANGUAGE_OPTIONS.find((item) => item.id === lang);
  return found ?? STUDY_LANGUAGE_OPTIONS[0];
}

export function toSarvamTtsLanguage(lang?: string): SarvamTtsLanguageCode {
  return getStudyLanguageMeta(lang).sarvamTtsCode;
}

export function toSarvamSttLanguage(lang?: string): string {
  const clean = (lang ?? '').trim();
  if (!clean || clean === 'unknown' || clean === 'auto') {
    return 'unknown';
  }
  return getStudyLanguageMeta(clean).sarvamSttCode;
}

export function toSpeechRecognitionLang(lang?: string): string {
  return getStudyLanguageMeta(lang).speechRecLang;
}

const LANGUAGE_NAME_TO_CODE: Record<string, StudyLanguage> = {
  english: 'en-IN',
  hindi: 'hi-IN',
  telugu: 'te-IN',
  tenglish: 'mixed-te-en',
  tamil: 'ta-IN',
  kannada: 'kn-IN',
  malayalam: 'ml-IN',
  bengali: 'bn-IN',
  bangla: 'bn-IN',
  gujarati: 'gu-IN',
  marathi: 'mr-IN',
  punjabi: 'pa-IN',
  odia: 'od-IN',
  oriya: 'od-IN',
};

/**
 * Detects explicit requests like "Can you talk in Telugu?" or "Speak in Hindi"
 * so MIKO switches speaking + Sarvam TTS language seamlessly.
 */
export function detectRequestedLanguageSwitch(query: string): StudyLanguage | null {
  const clean = query.trim().toLowerCase();
  if (!clean) return null;

  const directMatch = clean.match(
    /\b(?:talk|speak|explain|reply|teach|chat|answer|switch|respond)\b[^.?!]{0,24}\b(english|hindi|telugu|tenglish|tamil|kannada|malayalam|bengali|bangla|gujarati|marathi|punjabi|odia|oriya)\b/i
  );
  if (directMatch?.[1]) {
    return LANGUAGE_NAME_TO_CODE[directMatch[1].toLowerCase()] ?? null;
  }

  const prefixMatch = clean.match(
    /\b(telugu|tenglish|hindi|tamil|kannada|malayalam|bengali|bangla|gujarati|marathi|punjabi|odia|oriya)\s+(?:lo|mein|il|me|la)\b/i
  );
  if (prefixMatch?.[1]) {
    return LANGUAGE_NAME_TO_CODE[prefixMatch[1].toLowerCase()] ?? null;
  }

  const nativeScriptPairs: Array<[RegExp, StudyLanguage]> = [
    [/తెలుగు/, 'te-IN'],
    [/हिंदी|हिन्दी/, 'hi-IN'],
    [/தமிழ்/, 'ta-IN'],
    [/ಕನ್ನಡ/, 'kn-IN'],
    [/മലയാളം/, 'ml-IN'],
    [/বাংলা/, 'bn-IN'],
    [/ગુજરાતી/, 'gu-IN'],
    [/मराठी/, 'mr-IN'],
    [/ਪੰਜਾਬੀ/, 'pa-IN'],
    [/ଓଡ଼ିଆ/, 'od-IN'],
  ];
  for (const [pattern, code] of nativeScriptPairs) {
    if (pattern.test(query)) return code;
  }

  return null;
}
