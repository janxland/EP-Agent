/**
 * 生成 UUID v4 的跨环境安全函数。
 *
 * 优先使用 Web Crypto API 的 crypto.randomUUID()（现代浏览器 / Node.js 19+），
 * 不支持时回退到 crypto.getRandomValues() + 手动格式化。
 */
export function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // Fallback：使用 crypto.getRandomValues() 生成符合 UUID v4 格式的 ID
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  // RFC 4122 version 4
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return Array.from(bytes)
    .map((b, i) =>
      [4, 6, 8, 10].includes(i) ? '-' + b.toString(16).padStart(2, '0') : b.toString(16).padStart(2, '0')
    )
    .join('')
}
