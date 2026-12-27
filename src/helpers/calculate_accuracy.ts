import { AccuracyDetail, AccuracyResult } from "../types";
import { normalize } from "./helpers";

export const levenshtein = (a: string, b: string): number => {
  const matrix: number[][] = Array.from({ length: b.length + 1 }, (_, i) => [
    i,
  ]);

  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b[i - 1] === a[j - 1]) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + 1,
        );
      }
    }
  }

  return matrix[b.length][a.length];
};

function similarity(a: string, b: string): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const distance = levenshtein(a, b);
  const raw = 1 - distance / Math.max(a.length, b.length);

  // For short words (<= 3 chars), a single edit (e.g. "a" vs "al", "te" vs "de")
  // produces raw similarity of 0.5, which is below the 0.6 match threshold.
  // Boost these so 1-edit short words count as partial matches.
  if (Math.min(a.length, b.length) <= 3 && distance <= 1) {
    return Math.max(raw, 0.6);
  }

  return raw;
}

const normalizeWords = (words: string[]) =>
  words.map(normalize).filter(Boolean);

// Keep multi-word names together so "de" in "Ciudad de México" never exempts
// every occurrence of "de" elsewhere in the transcript.
function markNames(
  details: AccuracyDetail[],
  targets: string[],
  names: string[],
) {
  const phrases = names
    .map((name) => normalizeWords(name.split(/\s+/)))
    .filter((parts) => parts.length)
    .sort((a, b) => b.length - a.length);
  const spans: { start: number; end: number }[] = [];
  for (let start = 0; start < targets.length; start++) {
    const phrase = phrases.find((parts) =>
      parts.every((part, offset) => part === targets[start + offset]),
    );
    if (!phrase) continue;
    const end = start + phrase.length;
    for (let i = start; i < end; i++) details[i].isProperNoun = true;
    spans.push({ start, end });
    start = end - 1;
  }
  return spans;
}

function matchScore(spoken: string, target: string, detail: AccuracyDetail) {
  // A correctly spoken name always counts. Only the contextual rule below
  // can give credit for an omitted or mistranscribed name.
  if (detail.isProperNoun) return spoken === target ? 1 : 0;
  return similarity(spoken, target);
}

const backtrackMatches = (dp, spoken, targets, details) => {
  let i = spoken.length;
  let j = details.length;

  const matches = [];

  while (i > 0 && j > 0) {
    const tIdx = j - 1;
    // On ties keep the ordinary word that can anchor name credit, e.g. the
    // first "de" when the learner shortens "de Ciudad de México" to "de".
    if (details[tIdx].isProperNoun && dp[i][j] === dp[i][j - 1]) {
      j--;
      continue;
    }
    const score = matchScore(spoken[i - 1], targets[tIdx], details[tIdx]);

    if (
      score >= 0.6 &&
      Math.abs(dp[i][j] - (dp[i - 1][j - 1] + score)) < 1e-9
    ) {
      matches.push({ spokenIdx: i - 1, detailIdx: tIdx, score });
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  return matches.reverse();
};

const buildDpMatrix = (spoken, targets, details) => {
  const n = spoken.length;
  const m = details.length;

  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const score = matchScore(spoken[i - 1], targets[j - 1], details[j - 1]);

      if (score >= 0.6) {
        dp[i][j] = Math.max(
          dp[i - 1][j - 1] + score,
          dp[i - 1][j],
          dp[i][j - 1],
        );
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  return dp;
};

/** Align spoken words in order, then apply name credit using exact neighbors. */
export const calculateAccuracy = (
  spokenWords: string[],
  targetWords: string[],
  properNouns: string[] = [],
): AccuracyResult => {
  const originals = spokenWords
    .map((word) => word.replace(/["']/g, ""))
    .filter((word) => normalize(word));
  const spoken = originals.map(normalize);
  const details: AccuracyDetail[] = targetWords
    .filter((word) => normalize(word))
    .map((targetWord) => ({ targetWord, matched: false, isProperNoun: false }));
  const targets = details.map(({ targetWord }) => normalize(targetWord));
  const names = markNames(details, targets, properNouns);
  const dp = buildDpMatrix(spoken, targets, details);
  const matches = backtrackMatches(dp, spoken, targets, details);

  for (const { spokenIdx, detailIdx, score } of matches) {
    const detail = details[detailIdx];
    detail.matched = true;
    detail.spokenWord = score === 1 ? detail.targetWord : originals[spokenIdx];
    detail._spokenIndex = spokenIdx;
    detail._matchScore = score;
  }

  const correctNeighbor = (word?: AccuracyDetail) =>
    !word || word.isProperNoun || word._matchScore === 1;
  for (const { start, end } of names) {
    if (!correctNeighbor(details[start - 1]) || !correctNeighbor(details[end]))
      continue;
    for (let i = start; i < end; i++) {
      const detail = details[i];
      detail.matched = true;
      detail.spokenWord = detail.targetWord;
      detail._matchScore = 1;
    }
  }

  const totalWords = details.length;
  const score = details.reduce((sum, d) => sum + (d._matchScore ?? 0), 0);
  return {
    percentage: totalWords ? Math.floor((score / totalWords) * 100) : 100,
    matchedWords: details.filter((d) => d.matched).length,
    totalWords,
    details,
  };
};
