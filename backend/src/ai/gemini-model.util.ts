import { ConfigService } from '@nestjs/config';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

/**
 * Resolves the configured Gemini model name while automatically upgrading
 * empty values or the deprecated `gemini-2.5-flash` model to `gemini-3.8-flash`.
 */
export function resolveGeminiModel(configService: ConfigService): string {
  const rawModel = configService.get<string>('GEMINI_MODEL')?.trim();
  return !rawModel || rawModel === 'gemini-2.5-flash'
    ? DEFAULT_GEMINI_MODEL
    : rawModel;
}
