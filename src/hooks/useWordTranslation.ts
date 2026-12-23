import { useEffect, useRef, useState } from "react";
import { fetchVocabTranslation } from "../requests";
import type { VocabCacheEntry } from "../types";

export interface WordTranslationOptions {
  word: string;
  sentenceText: string;
  sentenceTranslation?: string | null;
  onTranslationFetched?: (translation: string) => void;
  vocabCache?: VocabCacheEntry[];
  onVocabCacheUpdate?: (entry: VocabCacheEntry) => void;
}

export function useWordTranslation({
  word,
  sentenceText,
  sentenceTranslation,
  onTranslationFetched,
  vocabCache,
  onVocabCacheUpdate,
}: WordTranslationOptions) {
  const [result, setResult] = useState<VocabCacheEntry | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const cached = vocabCache?.find((entry) => entry.word === word);
  const cacheUpdate = useRef(onVocabCacheUpdate);
  useEffect(() => {
    cacheUpdate.current = onVocabCacheUpdate;
  }, [onVocabCacheUpdate]);

  useEffect(() => {
    setResult(null);
    setFailed(false);
    if (!word || cached) return;
    let cancelled = false;
    fetchVocabTranslation({
      vocabWord: word,
      sentenceText,
      sentenceTranslation,
    })
      .then(({ translation, alternateMeanings }) => {
        if (cancelled) return;
        if (!translation) {
          setFailed(true);
          return;
        }
        const entry = { word, translation, alternateMeanings };
        setResult(entry);
        onTranslationFetched?.(translation);
        cacheUpdate.current?.(entry);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [word, sentenceText, sentenceTranslation, cached, attempt]);

  const entry = cached ?? result;
  return {
    translation: entry?.translation,
    alternateMeanings: entry?.alternateMeanings ?? [],
    isLoading: !!word && !entry && !failed,
    failed,
    retry: () => setAttempt((n) => n + 1),
  };
}
