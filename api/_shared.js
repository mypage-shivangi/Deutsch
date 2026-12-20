const crypto = require('crypto');
const sha = s => crypto.createHash('sha256').update(String(s)).digest();

// 'ok' | 'bad' | 'not-configured'
function authorized(pass) {
  const secret = (process.env.APP_PASSPHRASE || '').trim();
  if (!secret) return 'not-configured';
  return crypto.timingSafeEqual(sha(String(pass || '').trim()), sha(secret)) ? 'ok' : 'bad';
}

function guard(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return false; }
  const a = authorized(req.body && req.body.passphrase);
  if (a === 'not-configured') { res.status(500).json({ error: 'APP_PASSPHRASE is not set in Vercel. Add it and redeploy.' }); return false; }
  if (a === 'bad') { res.status(401).json({ error: 'Wrong passphrase' }); return false; }
  return true;
}

function cleanMessages(msgs) {
  let m = (Array.isArray(msgs) ? msgs : [])
    .filter(x => x && (x.role === 'user' || x.role === 'model') && typeof x.text === 'string' && x.text.trim())
    .map(x => ({ role: x.role, text: x.text.slice(0, 2000) }))
    .slice(-24);
  while (m.length && m[0].role !== 'user') m.shift();   // Gemini wants to start with a user turn
  return m;
}

async function gemini({ system, contents, temperature }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set in Vercel.');
  const model = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { temperature: temperature ?? 0.7 }
      })
    });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || `Gemini error ${r.status}`);
  const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
  const text = parts.map(p => p.text || '').join('').trim();
  if (!text) throw new Error('Gemini returned no text (possibly blocked). Try rephrasing.');
  return text;
}

const toContents = msgs => msgs.map(m => ({ role: m.role, parts: [{ text: m.text }] }));

module.exports = { guard, cleanMessages, gemini, toContents };
