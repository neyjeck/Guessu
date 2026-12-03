export function resolveAllowedCorsOrigins(
  rawCorsOrigin?: string,
  nodeEnv?: string,
): string[] {
  const isProduction = nodeEnv === 'production';

  const origins = (rawCorsOrigin ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0 && (!isProduction || origin !== '*'));

  if (origins.length > 0) {
    return origins;
  }

  if (isProduction) {
    return [];
  }

  return ['http://localhost:5173'];
}

export function createCorsOriginChecker(
  rawCorsOrigin?: string,
  nodeEnv?: string,
): (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
) => void {
  const allowedSet = new Set(resolveAllowedCorsOrigins(rawCorsOrigin, nodeEnv));

  return (origin, callback) => {
    // Allow non-browser / same-origin requests without an Origin header (e.g. healthchecks)
    if (!origin) {
      callback(null, true);
      return;
    }

    const normalized = origin.trim().replace(/\/+$/, '');
    if (allowedSet.has(normalized)) {
      callback(null, true);
      return;
    }

    callback(null, false);
  };
}
