/**
 * Detects wake phrases like "Hey MIKO", "Hey hey MIKO", or the learner's custom agent name
 * (with resilient phonetic matches for browser SpeechRecognition) and extracts any trailing command.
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
    .replace(/[^a-z0-9]/g, '')
    .trim();

  const aliases = ['miko', 'mico', 'meeko', 'meeco', 'mika', 'niko'];
  if (normalizedCustom && !aliases.includes(normalizedCustom)) {
    aliases.unshift(normalizedCustom);
  }

  const escapedAliases = aliases.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  // Matches e.g. "hey miko", "hey hey miko", "hi miko", "ok miko", or standalone "miko ..."
  const regex = new RegExp(
    `(?:\\b(?:hey|hi|ok|okay|hello|yo)(?:\\s+(?:hey|hi))?\\s+)?\\b(?:${escapedAliases})\\b[,:.!?\\s]*(.*)$`,
    'i'
  );

  const match = clean.match(regex);
  if (!match) {
    return { matched: false, trailingQuery: '', isAgreementCheck: false };
  }

  const trailing = (match[1] ?? '').trim();
  const isAgreementCheck =
    /\b(agree|right|correct|true|back|here|ready|ok|okay|listening)\b/i.test(clean) &&
    trailing.split(/\s+/).filter(Boolean).length <= 5;

  return {
    matched: true,
    trailingQuery: trailing,
    isAgreementCheck,
  };
}
