// Blocks contact details hidden in text that is visible before an unlock.
const patterns = [
  /[a-z0-9._%+-]+\s*(?:@|\(at\)|\[at\]|\sat\s)\s*[a-z0-9-]+\s*(?:\.|\(dot\)|\[dot\]|\sdot\s)\s*(?:com|co|ke|org|net|io|info)\b/i,
  /(?:https?:\/\/|www\.)\S+/i,
  /\b[a-z0-9-]+\.(?:com|co\.ke|ke|org|net|info|me|ly)\b/i,
  /(?:^|\s)@[a-z0-9_.]{3,}/i,
  /(?:\+?\s*2\s*5\s*4|\b0)(?:[\s.\-_()*/|,]*)[17](?:[\s.\-_()*/|,]*\d){8}/,
  /(?:\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b[\s,.-]*){7,}/i,
  /\b(?:whatsapp|telegram|instagram|facebook|tiktok|twitter|linkedin)\b\s*(?::|handle|me\b|@)/i,
  /\b(?:call|text|dm|inbox)\s+(?:me|us)\b/i,
]
export function hasContact(value, names = []) {
  const s = String(value).normalize('NFKC').replace(/[​-‍﻿]/g, '')
  if (patterns.some((p) => p.test(s))) return true
  const lower = s.toLowerCase()
  return names.some((n) => n && n.trim().length >= 4 && lower.includes(n.trim().toLowerCase()))
}
