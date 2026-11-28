import { ConfigService } from '@nestjs/config';

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

export const DEFAULT_GROQ_FALLBACK_MODELS: readonly string[] = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
];

const DEPRECATED_GROQ_MODELS = new Set<string>(['llama-3.3-70b-versatile']);

/**
 * Resolves the ordered list of Groq chat models to try, honoring optional
 * `GROQ_MODELS` (comma-separated) and `GROQ_MODEL` env overrides while
 * filtering out deprecated models (`llama-3.3-70b-versatile`).
 */
export function resolveGroqModels(configService: ConfigService): string[] {
  const models: string[] = [];

  const rawList = configService.get<string>('GROQ_MODELS')?.trim();
  if (rawList) {
    for (const entry of rawList.split(',')) {
      const cleaned = entry.trim();
      if (
        cleaned &&
        !DEPRECATED_GROQ_MODELS.has(cleaned.toLowerCase()) &&
        !models.includes(cleaned)
      ) {
        models.push(cleaned);
      }
    }
  }

  const rawSingle = configService.get<string>('GROQ_MODEL')?.trim();
  if (
    rawSingle &&
    !DEPRECATED_GROQ_MODELS.has(rawSingle.toLowerCase()) &&
    !models.includes(rawSingle)
  ) {
    models.push(rawSingle);
  }

  for (const fallback of DEFAULT_GROQ_FALLBACK_MODELS) {
    if (!models.includes(fallback)) {
      models.push(fallback);
    }
  }

  return models;
}
