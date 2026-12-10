const { guard, cleanMessages, gemini, toContents } = require('./_shared');

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const stripFences = t => t.replace(/^```(?:markdown|md)?\s*\n/i, '').replace(/\n```\s*$/, '').trim();

async function format(req, res) {
  const msgs = cleanMessages(req.body.messages);
  if (!msgs.length) return res.status(400).json({ error: 'The chat is empty.' });
  const topic = String(req.body.topic || 'Chat').slice(0, 100);
  const transcript = msgs.map(m => `${m.role === 'user' ? 'LEARNER' : 'PARTNER'}: ${m.text}`).join('\n');
  const system =
`Convert a German practice conversation into a study-notebook entry in EXACTLY this markdown format:

---
title: <short English title>
date: ${today()}
topic: ${topic}
---
## <group heading, German – English>
> <optional short grammar note>

Q: <German question> | <English translation>
A: <German answer> | <English translation> | <optional short note>

Rules:
- A blank line separates exchanges. Several A: lines may follow one Q: line. Use R: for a short reaction line.
- Use ONLY sentences that occur in the conversation. Where the learner made a mistake, use the corrected German and put a short note about the correction.
- Do not invent new sentences. Keep the German as it was said otherwise.
- Output the markdown only, with no code fences and no commentary.`;
  const text = stripFences(await gemini({
    system, temperature: 0.2,
    contents: [{ role: 'user', parts: [{ text: transcript }] }]
  }));
  res.status(200).json({ markdown: text });
}

const gh = (path, token, opts = {}) => fetch(`https://api.github.com${path}`, {
  ...opts,
  headers: {
    Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json',
    'User-Agent': 'deutsch-heft', 'X-GitHub-Api-Version': '2022-11-28',
    ...(opts.headers || {})
  }
});

async function commit(req, res) {
  const repo = process.env.GITHUB_REPO, token = process.env.GITHUB_TOKEN;
  const branch = process.env.GITHUB_BRANCH || 'main';
  const dir = (process.env.GITHUB_CONTENT_DIR || 'content').replace(/^\/|\/$/g, '');
  if (!repo || !token) return res.status(500).json({ error: 'GITHUB_REPO and GITHUB_TOKEN must be set in Vercel to save.' });

  const md = String(req.body.markdown || '').replace(/\r\n/g, '\n').trim() + '\n';
  if (md.length > 60000) return res.status(400).json({ error: 'Entry is too long.' });
  if (!/^[QAR]:/m.test(md)) return res.status(400).json({ error: 'No Q:/A: lines found. Check the format.' });

  const title = (md.match(/^title:\s*(.+)$/m) || [, 'entry'])[1];
  const dm = (md.match(/^date:\s*(\d{4}-\d{2}-\d{2})\s*$/m) || [])[1] || today();
  const slug = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'entry';

  let path = '';
  for (let i = 1; i <= 20; i++) {
    const p = `${dir}/${dm}-${slug}${i > 1 ? '-' + i : ''}.md`;
    const r = await gh(`/repos/${repo}/contents/${p}?ref=${encodeURIComponent(branch)}`, token);
    if (r.status === 404) { path = p; break; }
    if (!r.ok && r.status !== 200) {
      const j = await r.json().catch(() => ({}));
      return res.status(502).json({ error: `GitHub: ${j.message || r.status}` });
    }
  }
  if (!path) return res.status(409).json({ error: 'Too many entries with that name today.' });

  const put = await gh(`/repos/${repo}/contents/${path}`, token, {
    method: 'PUT',
    body: JSON.stringify({ message: `Add ${path}`, content: Buffer.from(md, 'utf8').toString('base64'), branch })
  });
  const j = await put.json().catch(() => ({}));
  if (!put.ok) return res.status(502).json({ error: `GitHub: ${j.message || put.status}` });
  res.status(200).json({ path });
}

module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  try {
    const action = req.body && req.body.action;
    if (action === 'format') return await format(req, res);
    if (action === 'commit') return await commit(req, res);
    res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
