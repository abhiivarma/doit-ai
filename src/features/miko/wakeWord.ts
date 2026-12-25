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

/**
 * Recognizes direct microphone / presence checks like "Can you hear me?" or "Are you listening?"
 * so MIKO answers immediately aloud ("Yes, I am hearing you!") without running heavy doc lookup.
 */
export function detectConversationalCheck(
  transcript: string,
  agentName = 'MIKO'
): { matched: boolean; replyText: string } {
  const clean = transcript.trim();
  if (!clean) return { matched: false, replyText: '' };

  if (/\b(can you hear me|do you hear me|are you hearing me|can u hear me|you hear me|mic check|testing mic|are you listening)\b/i.test(clean)) {
    return {
      matched: true,
      replyText: `Yes, I am hearing you loud and clear. Kindly proceed with your question or share the topic you are studying.`,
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
