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

export function toSpeechRecognitionLang(lang?: string): string {
  return getStudyLanguageMeta(lang).speechRecLang;
}
