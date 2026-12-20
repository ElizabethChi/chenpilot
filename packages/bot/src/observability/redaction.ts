const REDACTED = "[REDACTED]";

const SENSITIVE_KEY_PATTERN =
  /(?:private[\s_-]?key|secret(?:[\s_-]?key)?|password|passphrase|mnemonic|seed(?:[\s_-]?phrase)?|api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|authorization|bearer|recipient|destination|transaction|payload|signing[\s_-]?key|secret[\s_-]?key)/i;

const ASSIGNMENT_PATTERN =
  /((?:["']?(?:private[\s_-]?key|secret(?:[\s_-]?key)?|password|passphrase|mnemonic|seed(?:[\s_-]?phrase)?|api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|authorization|bearer|recipient|destination|transaction|payload|signing[\s_-]?key|secret[\s_-]?key)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi;

const STELLAR_SECRET_PATTERN = /\bS[A-Z2-7]{55}\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+\b/gi;

export function redactSensitiveText(value: unknown, additionalSecrets: readonly string[] = []): string {
  if (value === null || value === undefined) return "";

  let text: string;
  if (value instanceof Error) {
    text = value.message || value.name;
  } else if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  }

  text = text
    .replace(BEARER_PATTERN, `Bearer ${REDACTED}`)
    .replace(STELLAR_SECRET_PATTERN, REDACTED)
    .replace(ASSIGNMENT_PATTERN, `$1${REDACTED}`);

  for (const secret of additionalSecrets) {
    if (!secret) continue;
    text = text.split(secret).join(REDACTED);
  }

  return text;
}

export function redactForLog(value: unknown, additionalSecrets: readonly string[] = []): string {
  return redactSensitiveText(value, additionalSecrets);
}

export function safeErrorMessage(
  error: unknown,
  fallback = "An unexpected error occurred"
): string {
  const text = redactSensitiveText(error);
  if (/sentinel|secret|token|password|passphrase|mnemonic|recipient|destination|transaction|payload|private[\s_-]?key/i.test(text)) {
    return fallback;
  }

  if (error instanceof Error) {
    const message = redactSensitiveText(error.message);
    if (!message || message.includes(REDACTED)) {
      return fallback;
    }
    if (SENSITIVE_KEY_PATTERN.test(message)) {
      return fallback;
    }
    return message;
  }

  const message = redactSensitiveText(error);
  if (!message || message.includes(REDACTED) || SENSITIVE_KEY_PATTERN.test(message)) {
    return fallback;
  }
  return message;
}

export function safeBackendError(error: unknown): {
  code: "BACKEND_ERROR";
  message: "Backend request failed";
} {
  return { code: "BACKEND_ERROR", message: "Backend request failed" };
}
