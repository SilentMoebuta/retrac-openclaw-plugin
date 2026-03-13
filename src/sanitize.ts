/**
 * Sanitization helpers for trajectory state persistence and display.
 */

const SENSITIVE_KEY_PATTERN = /(authorization|token|secret|password|cookie|api[_-]?key|access[_-]?key|private[_-]?key)/i;

type SanitizeOptions = {
  maxDepth?: number;
  maxArrayLength?: number;
  maxObjectKeys?: number;
  maxStringLength?: number;
};

const defaultOptions: Required<SanitizeOptions> = {
  maxDepth: 4,
  maxArrayLength: 20,
  maxObjectKeys: 40,
  maxStringLength: 2_000,
};

export function truncateText(value: string, maxLength = 500): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, maxLength)}... [truncated ${value.length - maxLength} chars]`;
}

export function sanitizeForStorage(
  value: unknown,
  options: SanitizeOptions = {}
): unknown {
  const resolved = { ...defaultOptions, ...options };
  const seen = new WeakSet<object>();
  return sanitizeValue(value, resolved, seen, 0);
}

export function safeJsonStringify(
  value: unknown,
  options: SanitizeOptions = {}
): string {
  return JSON.stringify(sanitizeForStorage(value, options), null, 2);
}

export function summarizeForDisplay(value: unknown, maxLength = 200): string {
  if (typeof value === 'string') {
    return truncateText(value, maxLength);
  }
  return truncateText(
    JSON.stringify(
      sanitizeForStorage(value, {
        maxDepth: 3,
        maxArrayLength: 10,
        maxObjectKeys: 20,
        maxStringLength: maxLength,
      })
    ) ?? String(value),
    maxLength
  );
}

function sanitizeValue(
  value: unknown,
  options: Required<SanitizeOptions>,
  seen: WeakSet<object>,
  depth: number
): unknown {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  if (typeof value === 'string') {
    return truncateText(value, options.maxStringLength);
  }

  if (typeof value === 'bigint') {
    return `${value.toString()}n`;
  }

  if (typeof value === 'symbol') {
    return String(value);
  }

  if (typeof value === 'function') {
    return `[Function ${value.name || 'anonymous'}]`;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: truncateText(value.message, options.maxStringLength),
      stack: value.stack
        ? truncateText(value.stack, options.maxStringLength)
        : undefined,
    };
  }

  if (depth >= options.maxDepth) {
    if (Array.isArray(value)) {
      return `[Array(${value.length})]`;
    }
    return '[Object]';
  }

  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);

    if (Array.isArray(value)) {
      const items = value
        .slice(0, options.maxArrayLength)
        .map((item) => sanitizeValue(item, options, seen, depth + 1));
      if (value.length > options.maxArrayLength) {
        items.push(`[+${value.length - options.maxArrayLength} more items]`);
      }
      return items;
    }

    const result: Record<string, unknown> = {};
    const entries = Object.entries(value).slice(0, options.maxObjectKeys);

    for (const [key, entryValue] of entries) {
      result[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? '[Redacted]'
        : sanitizeValue(entryValue, options, seen, depth + 1);
    }

    const totalKeys = Object.keys(value).length;
    if (totalKeys > options.maxObjectKeys) {
      result._truncatedKeys = totalKeys - options.maxObjectKeys;
    }

    return result;
  }

  return String(value);
}
