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
level: <A1, A2, B1 or B2: your best estimate>
---
## <topic name, German – English>
> <optional short note>

Q: <German question> | <English translation>
A: <German answer> | <English translation> | <optional short note>
G: <grammar rule name> | <one-sentence explanation in English> | <German example from the conversation>
V: <German word, with article for nouns> | <English> | <optional note such as plural>
M: <wrong German the learner wrote> | <correct German> | <short English explanation>

Rules:
- A blank line separates exchanges. Several A: lines may follow one Q: line. Use R: for a short reaction line.
- Put G:, V: and M: lines at the end of the topic, after the exchanges. Give 2-5 G: rules actually used, up to 12 V: words, and an M: line for every mistake the learner made.
- Use ONLY sentences that occur in the conversation. In A: lines use the corrected German.
- Do not invent new sentences. Output the markdown only, with no code fences and no commentary.`;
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


const cfg = () => {
  const repo = process.env.GITHUB_REPO, token = process.env.GITHUB_TOKEN;
  return {
    repo, token, ok: !!(repo && token),
    branch: process.env.GITHUB_BRANCH || 'main',
    dir: (process.env.GITHUB_CONTENT_DIR || 'content').replace(/^\/|\/$/g, '')
  };
};
const validId = id => /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(id) && !id.includes('..');

async function load(req, res) {
  const c = cfg(); const id = String(req.body.id || '');
  if (!c.ok) return res.status(500).json({ error: 'GITHUB_REPO and GITHUB_TOKEN must be set in Vercel.' });
  if (!validId(id)) return res.status(400).json({ error: 'Invalid entry id' });
  const r = await gh(`/repos/${c.repo}/contents/${c.dir}/${id}.md?ref=${encodeURIComponent(c.branch)}`, c.token);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).json({ error: `GitHub: ${j.message || r.status}` });
  res.status(200).json({ markdown: Buffer.from(j.content || '', 'base64').toString('utf8'), sha: j.sha });
}

async function update(req, res) {
  const c = cfg(); const id = String(req.body.id || '');
  if (!c.ok) return res.status(500).json({ error: 'GITHUB_REPO and GITHUB_TOKEN must be set in Vercel.' });
  if (!validId(id)) return res.status(400).json({ error: 'Invalid entry id' });
  const md = String(req.body.markdown || '').replace(/\r\n/g, '\n').trim() + '\n';
  if (md.length > 60000) return res.status(400).json({ error: 'Entry is too long.' });
  if (!/^[QAR]:/m.test(md)) return res.status(400).json({ error: 'No Q:/A: lines found. Check the format.' });
  const put = await gh(`/repos/${c.repo}/contents/${c.dir}/${id}.md`, c.token, {
    method: 'PUT',
    body: JSON.stringify({ message: `Edit ${id}.md`, content: Buffer.from(md, 'utf8').toString('base64'), sha: req.body.sha, branch: c.branch })
  });
  const j = await put.json().catch(() => ({}));
  if (put.status === 409 || put.status === 422) return res.status(409).json({ error: 'This file changed since you opened it. Close the editor and open it again.' });
  if (!put.ok) return res.status(502).json({ error: `GitHub: ${j.message || put.status}` });
  res.status(200).json({ ok: true });
}

async function analyze(req, res) {
  const md = String(req.body.markdown || '').slice(0, 20000);
  if (!md.trim()) return res.status(400).json({ error: 'Nothing to analyze.' });
  const system =
`You receive one German study topic in this markdown format: a "## heading", optional ">" notes, then Q:/A:/R: lines (German | English | note).
Return the SAME topic with every existing line unchanged, and append at the end:
> Level: <A1, A2, B1 or B2>   (only if there is no "Level:" note yet)
G: <rule name> | <one-sentence English explanation> | <German example taken from the text>   (2 to 5 rules actually used)
V: <German word, with article for nouns> | <English> | <short note, e.g. plural>   (up to 12 useful words from the text)
M: <wrong German> | <correct German> | <short English explanation>   (only where a note says something was corrected)
Keep any existing G:, V: or M: lines and do not duplicate them. Output markdown only, with no code fences and no commentary.`;
  const text = stripFences(await gemini({ system, temperature: 0.2, contents: [{ role: 'user', parts: [{ text: md }] }] }));
  res.status(200).json({ markdown: text });
}

const GUIDE = {
  B1: 'B1 (intermediate): connected sentences, weil/dass/wenn clauses, Perfekt and Präteritum of common verbs, everyday opinions',
  B2: 'B2 (upper intermediate): complex sentences, Konjunktiv II for polite or hypothetical speech, passive, connectors like obwohl/während, more precise vocabulary',
  C1: 'C1 (advanced): fluent and nuanced, idiomatic expressions, nominal style, Konjunktiv I where natural, varied register',
  C2: 'C2 (near-native): sophisticated and stylistically refined, rare idioms and collocations, subtle irony or understatement, precise register'
};
function splitSec(md, raw) {
  const L = md.split('\n'), isH = l => /^##(?!#)/.test(l.trim());
  const s = L.findIndex(l => isH(l) && l.replace(/^#+\s*/, '').trim() === raw.trim());
  if (s < 0) return null;
  let e = L.findIndex((l, i) => i > s && isH(l)); if (e < 0) e = L.length;
  return { before: L.slice(0, s), sec: L.slice(s, e), after: L.slice(e) };
}

async function addVersion(req, res) {
  const c = cfg(); const id = String(req.body.id || ''); const level = String(req.body.level || '').toUpperCase(); const raw = String(req.body.raw || '');
  if (!c.ok) return res.status(500).json({ error: 'GITHUB_REPO and GITHUB_TOKEN must be set in Vercel.' });
  if (!validId(id)) return res.status(400).json({ error: 'Invalid entry id' });
  if (!GUIDE[level]) return res.status(400).json({ error: 'Level must be B1, B2, C1 or C2.' });
  if (!raw.trim()) return res.status(400).json({ error: 'This topic has no "## heading" line, so a version cannot be attached. Add one with Edit first.' });
  const url = `/repos/${c.repo}/contents/${c.dir}/${id}.md`;
  const r = await gh(`${url}?ref=${encodeURIComponent(c.branch)}`, c.token);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).json({ error: `GitHub: ${j.message || r.status}` });
  const md = Buffer.from(j.content || '', 'base64').toString('utf8').replace(/\r\n/g, '\n');
  const s = splitSec(md, raw);
  if (!s) return res.status(404).json({ error: 'Topic not found in the file. Reload the page and try again.' });
  const cut = s.sec.findIndex(l => /^###/.test(l.trim()));
  const original = (cut < 0 ? s.sec : s.sec.slice(0, cut)).filter(l => /^[QAR]:/.test(l.trim()) || !l.trim()).join('\n').trim();
  if (!/^[QAR]:/m.test(original)) return res.status(400).json({ error: 'No dialogue found in this topic.' });
  const system =
`You rewrite a German dialogue for a learner at a higher CEFR level.
Target level: ${GUIDE[level]}.
Keep the same situation, the same speakers, and the same number and order of exchanges. Use the same line format: Q:/A:/R: <German> | <English translation> | <optional short note naming a notable new structure or word>. Separate exchanges with a blank line.
The German must be natural and correct. Output only the lines: no headings, no code fences, no commentary.`;
  const text = stripFences(await gemini({ system, temperature: 0.5, contents: [{ role: 'user', parts: [{ text: original }] }] }));
  if (!/^[QAR]:/m.test(text)) return res.status(502).json({ error: 'Gemini did not return a dialogue. Try again.' });
  let sec = s.sec;
  const st = sec.findIndex(l => new RegExp('^###\\s*' + level + '\\b', 'i').test(l.trim()));
  if (st >= 0) { let en = sec.findIndex((l, i) => i > st && /^###/.test(l.trim())); if (en < 0) en = sec.length; sec = [...sec.slice(0, st), ...sec.slice(en)]; }
  const newSec = sec.join('\n').replace(/\s+$/, '') + `\n\n### ${level}\n\n` + text.trim();
  const out = [s.before.join('\n').replace(/\s+$/, ''), newSec, s.after.join('\n').replace(/^\s+/, '')].filter(Boolean).join('\n\n') + '\n';
  const put = await gh(url, c.token, { method: 'PUT', body: JSON.stringify({ message: `Add ${level} version to ${id}.md`, content: Buffer.from(out, 'utf8').toString('base64'), sha: j.sha, branch: c.branch }) });
  const pj = await put.json().catch(() => ({}));
  if (!put.ok) return res.status(put.status === 409 ? 409 : 502).json({ error: put.status === 409 ? 'The file changed while generating. Try again.' : `GitHub: ${pj.message || put.status}` });
  res.status(200).json({ block: text.trim() });
}

async function saveMerges(req, res) {
  const c = cfg(); const list = req.body.merges;
  if (!c.ok) return res.status(500).json({ error: 'GITHUB_REPO and GITHUB_TOKEN must be set in Vercel.' });
  const ok = Array.isArray(list) && list.length <= 100 && list.every(m => m && /^m-[a-z0-9-]{1,40}$/.test(m.id) && typeof m.name === 'string' && m.name.trim() && m.name.length <= 80 &&
    Array.isArray(m.members) && m.members.length <= 30 && m.members.every(k => typeof k === 'string' && k.length <= 200));
  if (!ok) return res.status(400).json({ error: 'Invalid merge data.' });
  const url = `/repos/${c.repo}/contents/${c.dir}/merges.json`;
  const g = await gh(`${url}?ref=${encodeURIComponent(c.branch)}`, c.token);
  let sha; if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) return res.status(502).json({ error: `GitHub: ${g.status}` });
  const body = { message: 'Update merged topics', content: Buffer.from(JSON.stringify(list, null, 2) + '\n', 'utf8').toString('base64'), branch: c.branch };
  if (sha) body.sha = sha;
  const put = await gh(url, c.token, { method: 'PUT', body: JSON.stringify(body) });
  const pj = await put.json().catch(() => ({}));
  if (!put.ok) return res.status(502).json({ error: `GitHub: ${pj.message || put.status}` });
  res.status(200).json({ ok: true });
}

async function review(req, res) {
  const st = req.body.stats, early = req.body.early, late = req.body.late;
  const strs = a => Array.isArray(a) && a.length <= 20 && a.every(x => typeof x === 'string' && x.length <= 300);
  if (!st || typeof st !== 'object' || JSON.stringify(st).length > 4000 || !strs(early) || !strs(late)) return res.status(400).json({ error: 'Invalid review data.' });
  const system =
`You are a direct, honest German coach reviewing a learner's progress. Use only the data provided; the sentences are the learner's own answers.
1) Estimate the CEFR level of the EARLIEST sentences and of the RECENT sentences separately, with one-line evidence each.
2) What has improved (cite evidence). 3) What has not improved or keeps going wrong. 4) Three concrete next steps for the next two weeks.
Do not flatter. If the data is too small or one-sided to conclude, say so plainly. Maximum 250 words. Use short "-" bullet lists and plain text.`;
  const text = await gemini({ system, temperature: 0.4, contents: [{ role: 'user', parts: [{ text: JSON.stringify({ stats: st, earliest: early, recent: late }) }] }] });
  res.status(200).json({ text });
}

async function deleteTopic(req, res) {
  const c = cfg(); const id = String(req.body.id || ''); const raw = String(req.body.raw || '');
  if (!c.ok) return res.status(500).json({ error: 'GITHUB_REPO and GITHUB_TOKEN must be set in Vercel.' });
  if (!validId(id)) return res.status(400).json({ error: 'Invalid entry id' });
  const url = `/repos/${c.repo}/contents/${c.dir}/${id}.md`;
  const r = await gh(`${url}?ref=${encodeURIComponent(c.branch)}`, c.token);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).json({ error: `GitHub: ${j.message || r.status}` });
  const md = Buffer.from(j.content || '', 'base64').toString('utf8').replace(/\r\n/g, '\n');
  let out = null;
  if (raw.trim()) {
    const s = splitSec(md, raw);
    if (!s) return res.status(404).json({ error: 'Topic not found in the file. Reload the page and try again.' });
    if ([...s.before, ...s.after].some(l => /^##(?!#)/.test(l.trim())))
      out = [s.before.join('\n').replace(/\s+$/, ''), s.after.join('\n').replace(/^\s+/, '')].filter(Boolean).join('\n\n') + '\n';
  }
  const body = out === null
    ? { message: `Delete ${id}.md`, sha: j.sha, branch: c.branch }
    : { message: `Delete topic from ${id}.md`, content: Buffer.from(out, 'utf8').toString('base64'), sha: j.sha, branch: c.branch };
  const w = await gh(url, c.token, { method: out === null ? 'DELETE' : 'PUT', body: JSON.stringify(body) });
  const wj = await w.json().catch(() => ({}));
  if (!w.ok) return res.status(w.status === 409 ? 409 : 502).json({ error: w.status === 409 ? 'The file changed meanwhile. Reload and try again.' : `GitHub: ${wj.message || w.status}` });
  res.status(200).json({ deleted: out === null ? 'file' : 'topic' });
}

module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  try {
    const action = req.body && req.body.action;
    if (action === 'format') return await format(req, res);
    if (action === 'commit') return await commit(req, res);
    if (action === 'load') return await load(req, res);
    if (action === 'analyze') return await analyze(req, res);
    if (action === 'review') return await review(req, res);
    if (action === 'deleteTopic') return await deleteTopic(req, res);
    if (action === 'addVersion') return await addVersion(req, res);
    if (action === 'saveMerges') return await saveMerges(req, res);
    if (action === 'update') return await update(req, res);
    res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
