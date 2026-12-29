import type { StudyLanguage } from '@/lib/contracts/entities';

const INDIC_MIKO_ALIASES = [
  'मीको',
  'मिको',
  'మికో',
  'మీకో',
  'மிகோ',
  'மீகோ',
  'ಮಿಕೋ',
  'ಮೀಕೋ',
  'മികോ',
  'മീകോ',
  'মিকো',
  'মীকো',
  'મિકો',
  'મીકો',
  'ਮਿਕੋ',
  'ਮੀਕੋ',
  'ମିକୋ',
  'ମୀକୋ',
];

const INDIC_WAKE_PREFIXES = ['हे', 'हाय', 'ഹേ', 'హే', 'హాయ్', 'ஏய்', 'ಹೇ', 'হে', 'હે', 'ਹੇ', 'ହେ'];

/**
 * Detects wake phrases like "Hey MIKO", "Hey hey MIKO", Indic script variants, or the learner's
 * custom agent name (with resilient phonetic matches for browser SpeechRecognition) and extracts any trailing command.
 */
export function detectWakePhrase(
  transcript: string,
  agentName = 'MIKO'
): { matched: boolean; trailingQuery: string; isAgreementCheck: boolean } {
  const clean = transcript.trim();
  if (!clean) {
    return { matched: false, trailingQuery: '', isAgreementCheck: false };
  }

  const normalizedCustom = agentName
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .trim();

  const asciiAliases = ['miko', 'mico', 'meeko', 'meeco', 'mika', 'niko'];
  if (normalizedCustom && /^[a-z0-9]+$/i.test(normalizedCustom) && !asciiAliases.includes(normalizedCustom)) {
    asciiAliases.unshift(normalizedCustom);
  }

  const escapedAscii = asciiAliases.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const asciiRegex = new RegExp(
    `(?:\\b(?:hey|hi|ok|okay|hello|yo)(?:\\s+(?:hey|hi))?\\s+)?\\b(?:${escapedAscii})\\b[,:.!?\\s]*(.*)$`,
    'i'
  );

  let match = clean.match(asciiRegex);
  if (!match) {
    const nonAsciiAliases = [...INDIC_MIKO_ALIASES];
    if (normalizedCustom && !/^[a-z0-9]+$/i.test(normalizedCustom)) {
      nonAsciiAliases.unshift(normalizedCustom);
    }
    const escapedIndic = nonAsciiAliases.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const escapedPrefixes = INDIC_WAKE_PREFIXES.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const indicRegex = new RegExp(
      `(?:(?:${escapedPrefixes})\\s+)?(?:${escapedIndic})[,:.!?\\s]*(.*)$`,
      'i'
    );
    match = clean.match(indicRegex);
  }

  if (!match) {
    return { matched: false, trailingQuery: '', isAgreementCheck: false };
  }

  const trailing = (match[1] ?? '').trim();
  const hasQuestionIntent =
    trailing.includes('?') ||
    /\b(what|why|how|when|where|which|who|whom|whose|explain|define|solve|tell|teach|compare|derive|calculate)\b/i.test(
      trailing
    );
  const isAgreementCheck =
    !hasQuestionIntent &&
    /\b(agree|right|correct|true|back|here|ready|ok|okay|listening)\b/i.test(clean) &&
    trailing.split(/\s+/).filter(Boolean).length <= 5;

  return {
    matched: true,
    trailingQuery: trailing,
    isAgreementCheck,
  };
}

/**
 * Recognizes direct microphone / presence checks like "Can you hear me?" or "Are you listening?"
 * so MIKO answers immediately aloud ("Yes, I am hearing you!") without running heavy doc lookup.
 */
export function detectConversationalCheck(
  transcript: string,
  agentName = 'MIKO',
  language: StudyLanguage = 'en-IN'
): { matched: boolean; replyText: string } {
  const clean = transcript.trim();
  if (!clean) return { matched: false, replyText: '' };

  if (/\b(can you hear me|do you hear me|are you hearing me|can u hear me|you hear me|mic check|testing mic|are you listening)\b/i.test(clean)) {
    const localized: Partial<Record<StudyLanguage, string>> = {
      'hi-IN': 'जी हाँ, मैं आपको स्पष्ट सुन रही हूँ। कृपया अपना प्रश्न पूछें।',
      'te-IN': 'అవును, నాకు మీ మాటలు స్పష్టంగా వినిపిస్తున్నాయి. దయచేసి మీ ప్రశ్న అడగండి.',
      'ta-IN': 'ஆம், உங்கள் குரல் தெளிவாகக் கேட்கிறது. உங்கள் கேள்வியைக் கேளுங்கள்.',
      'kn-IN': 'ಹೌದು, ನಿಮ್ಮ ಮಾತು ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸುತ್ತಿದೆ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಕೇಳಿ.',
      'ml-IN': 'അതെ, നിങ്ങളുടെ ശബ്ദം വ്യക്തമായി കേൾക്കുന്നുണ്ട്. ദയവായി ചോദ്യം ചോദിക്കൂ.',
      'bn-IN': 'হ্যাঁ, আমি আপনার কথা স্পষ্ট শুনতে পাচ্ছি। অনুগ্রহ করে আপনার প্রশ্ন জিজ্ঞাসা করুন।',
      'gu-IN': 'હા, હું તમને સ્પષ્ટ સાંભળી રહી છું. કૃપા કરીને તમારો પ્રશ્ન પૂછો.',
      'mr-IN': 'होय, मला तुमचा आवाज स्पष्ट ऐकू येत आहे. कृपया तुमचा प्रश्न विचारा.',
      'pa-IN': 'ਹਾਂਜੀ, ਮੈਨੂੰ ਤੁਹਾਡੀ ਆਵਾਜ਼ ਸਾਫ਼ ਸੁਣਾਈ ਦੇ ਰਹੀ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਸਵਾਲ ਪੁੱਛੋ।',
      'od-IN': 'ହଁ, ମୁଁ ଆପଣଙ୍କ କଥା ସ୍ପଷ୍ଟ ଭାବରେ ଶୁଣିପାରୁଛି। ଦୟାକରି ଆପଣଙ୍କ ପ୍ରଶ୍ନ ପଚାରନ୍ତୁ।',
    };
    return {
      matched: true,
      replyText:
        localized[language] ??
        `Yes, I am hearing you loud and clear. Kindly proceed with your question or share the topic you are studying.`,
    };
  }

  if (/\b(can you see me|do you see me|are you seeing me)\b/i.test(clean)) {
    return {
      matched: true,
      replyText: `Yes, I can observe your presence clearly. Kindly maintain your focus on your study session.`,
    };
  }

  if (new RegExp(`^(?:hey|hi|hello)\\s+${agentName.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}[!.,?\\s]*$`, 'i').test(clean)) {
    return {
      matched: true,
      replyText: `Good day. I am listening attentively. Kindly state your question or request.`,
    };
  }

  return { matched: false, replyText: '' };
}
