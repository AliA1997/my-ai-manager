// Removes secrets from text before it leaves this machine (Pinecone is shared with the whole team).
// Errors are often logged straight from an agent's transcript, which can contain keys and tokens.

// Names that usually hold a secret. The lookbehind lets a prefix through (DB_PASSWORD, GITHUB_TOKEN) without matching
// it, and the optional quote after the name covers JSON keys ("password": and \"password\":). Every quantifier below
// is bounded or cannot overlap its neighbour, so the rules stay linear on long text.
const NAMED = String.raw`((?<![A-Za-z0-9])(?:password|passwd|pwd|secret|client_secret|secret_access_key|token|access_token|api[_-]?key)(?:\\?["'])?\s*[:=]\s*)`;

const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED private key]"],
  [/\bpcsk_[A-Za-z0-9_]{20,}/g, "[REDACTED pinecone key]"],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g, "[REDACTED api key]"],
  [/\b(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/g, "[REDACTED github token]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED aws key]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, "[REDACTED slack token]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[REDACTED jwt]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]{16,}=*/g, "$1 [REDACTED]"],
  [/\bnpm_[A-Za-z0-9]{20,}/g, "[REDACTED npm token]"],
  [/\bglpat-[A-Za-z0-9_-]{20,}/g, "[REDACTED gitlab token]"],
  [/\bAIza[A-Za-z0-9_-]{30,}/g, "[REDACTED google key]"],
  // see's own sign-in cookie, under its current name and the older see_plan_<port> one.
  [/\b(see-plan=|see_plan_\d{1,5}=)[^\s;"',]+/g, "$1[REDACTED]"],
  // scheme://user:password@host: only the password goes.
  [/(:\/\/[^\s\/:@?#"'<>]{0,256}:)[^\s\/?#"'<>]{1,256}@/g, "$1[REDACTED]@"],
  // key=value and key: value, for names that usually hold a secret; the name is kept so the error still reads.
  // Escaped quotes first (JSON inside JSON), then quoted values of any length, then bare values.
  [new RegExp(`${NAMED}\\\\(["'])[^"'\\\\\\r\\n]{1,1024}\\\\\\2`, "gi"), "$1\\$2[REDACTED]\\$2"],
  [new RegExp(`${NAMED}(["'])(?:\\\\.|(?!\\2)[^\\\\\\r\\n]){1,1024}\\2`, "gi"), "$1$2[REDACTED]$2"],
  [new RegExp(`${NAMED}[^\\s"',;]{4,}`, "gi"), "$1[REDACTED]"],
];

/** `text` with known secret shapes replaced by [REDACTED ...]; anything that is not a string comes back unchanged. */
export function redactSecrets(text) {
  if (typeof text !== "string" || text === "") return text;
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, to);
  return out;
}
