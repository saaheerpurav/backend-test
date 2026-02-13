/**
 * Helpers for mentor–mentee matching: text normalization, synonyms/abbreviations.
 * Used by userService.getMatchedMentors / _matchScoreScholarGuide.
 */

// Common domain/specialty abbreviations and synonyms (lowercase). Expand to canonical form for matching.
const SYNONYMS = {
  cs: 'computer science',
  it: 'information technology',
  ml: 'machine learning',
  ai: 'artificial intelligence',
  dl: 'deep learning',
  nlp: 'natural language processing',
  cv: 'computer vision',
  pm: 'project management',
  dss: 'decision support systems',
  mis: 'management information systems',
  hci: 'human computer interaction',
  db: 'database',
  ds: 'data science',
  stat: 'statistics',
  stats: 'statistics',
  eng: 'engineering',
  tech: 'technology',
  mgmt: 'management',
  mgt: 'management',
  comp: 'computing',
  ee: 'electrical engineering',
  me: 'mechanical engineering',
  ce: 'civil engineering',
  chem: 'chemistry',
  bio: 'biology',
  econ: 'economics',
  psych: 'psychology',
  soc: 'sociology',
  pol: 'political science',
  phil: 'philosophy',
  hist: 'history',
  lit: 'literature',
  lang: 'languages',
  hum: 'humanities',
};

const MIN_TOKEN_LENGTH = 2;
const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'are', 'was', 'were', 'have', 'has', 'been', 'being', 'their', 'there', 'which', 'when', 'about', 'after', 'before', 'between', 'under', 'again', 'further', 'then', 'once', 'here', 'will', 'would', 'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'need', 'dare', 'ought', 'used', 'to', 'of', 'in', 'on', 'at', 'by', 'as', 'or', 'an', 'a', 'is', 'it', 'be', 'we', 'they', 'you', 'i', 'he', 'she', 'so', 'if', 'no', 'not']);

/**
 * Normalize a string for matching: lowercase, trim, expand known abbreviations.
 * Returns a string (not tokens) so callers can tokenize after.
 */
function normalizePhrase(s) {
  if (!s || typeof s !== 'string') return '';
  let t = s.toLowerCase().trim().replace(/\s+/g, ' ');
  const words = t.split(/\s+/);
  const expanded = words.map((w) => {
    const clean = w.replace(/[^\w]/g, '');
    return SYNONYMS[clean] || clean;
  });
  return expanded.join(' ');
}

/**
 * Tokenize and normalize for overlap: split on spaces, commas, &, /, filter short and stop words.
 * Expands abbreviations via synonyms and adds both the expansion and its word tokens so e.g. "cs" matches "computer science".
 * Returns array of tokens.
 */
function tokenizeAndNormalize(s, limit = 50) {
  if (!s || typeof s !== 'string') return [];
  const normalized = normalizePhrase(s);
  const raw = normalized.split(/[\s,/&]+/).map((t) => t.replace(/[^\w]/g, '').toLowerCase()).filter(Boolean);
  const expanded = raw.flatMap((t) => {
    if (SYNONYMS[t]) {
      const exp = SYNONYMS[t];
      const subTokens = exp.split(/\s+/).filter((x) => x.length >= MIN_TOKEN_LENGTH && !STOP_WORDS.has(x));
      return [t, exp, ...subTokens];
    }
    return [t];
  });
  const seen = new Set();
  const out = [];
  for (const t of expanded) {
    if (t.length < MIN_TOKEN_LENGTH || STOP_WORDS.has(t)) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Jaccard-like similarity: |intersection| / |union|. Returns 0..1.
 */
function jaccardTokens(a, b) {
  if (!a.length && !b.length) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const x of setA) {
    if (setB.has(x)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Count how many tokens from scholarTokens appear in guideText (or in guideTokens).
 */
function tokenOverlapCount(scholarTokens, guideTextOrTokens) {
  const guideSet = typeof guideTextOrTokens === 'string'
    ? new Set(tokenizeAndNormalize(guideTextOrTokens, 30))
    : new Set(guideTextOrTokens);
  return scholarTokens.filter((t) => t.length >= MIN_TOKEN_LENGTH && guideSet.has(t)).length;
}

module.exports = {
  normalizePhrase,
  tokenizeAndNormalize,
  jaccardTokens,
  tokenOverlapCount,
  SYNONYMS,
};
