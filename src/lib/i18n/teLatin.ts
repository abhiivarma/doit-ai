export const TE_LATIN_STRINGS = {
  welcomeHeading: 'Eeroju meeru emi poorthi chestaru?',
  mikoAway: 'Ekkadiki vellav? Come on, idi poorthi cheddam!',
  mikoStart: 'Ee okka prashnanu poorthi cheddam.',
  mikoWelcomeBack: 'Malli vachavu! Siddhama?',
  mikoEncouragement: 'Okka step matrame migilindi. Kalisi prayatniddam.',
} as const;

export function toBasicRomanizedTelugu(text: string): string {
  // Deterministic lightweight fallback when Sarvam transliterate endpoint is offline
  const map: Record<string, string> = {
    'నమస్కారం': 'Namaskaram',
    'మొదటి క్రమ క్షయం': 'Modati krama kshayam',
    'అర్ధాయువు': 'Ardhayuvu',
    'లిగాండ్': 'Ligand',
    'ఎక్కడికి వెళ్ళావ్': 'Ekkadiki vellav',
  };
  let out = text;
  for (const [te, lat] of Object.entries(map)) {
    out = out.replaceAll(te, lat);
  }
  return out;
}
