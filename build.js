// Reads content/*.md and writes public/data.json. Runs on every Vercel deploy.
const fs = require('fs'), path = require('path');
const dir = 'content', out = 'public';

function parse(file, raw) {
  const meta = {};
  let body = raw;
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (m) {
    m[1].split(/\r?\n/).forEach(l => {
      const i = l.indexOf(':');
      if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    });
    body = raw.slice(m[0].length);
  }
  const isLevel = s => /^[ABC][12]\b/i.test(s || '');
  const baseLevel = meta.level || (isLevel(meta.topic) ? meta.topic : '');
  const mk = title => ({ title, notes: [], level: '', grammar: [], vocab: [], mistakes: [], exchanges: [], versions: {} });
  let ex = { lines: [] };
  let cur = mk('');
  let list = cur.exchanges;
  list.push(ex);
  const groups = [cur];
  const addMistake = (wrong, correct, why, sentence) => {
    if (wrong && correct && wrong !== correct && !cur.mistakes.some(x => x.wrong === wrong && x.correct === correct))
      cur.mistakes.push({ wrong, correct, why: why || '', sentence: sentence || '' });
  };
  for (const line of body.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) { if (ex.lines.length) { ex = { lines: [] }; list.push(ex); } continue; }
    if (/^###/.test(t)) {
      const vm = t.match(/^###\s*(B1|B2|C1|C2)\b/i);
      if (vm) { list = cur.versions[vm[1].toUpperCase()] = []; ex = { lines: [] }; list.push(ex); }
      continue;
    }
    if (t.startsWith('##')) { cur = mk(t.replace(/^#+\s*/, '')); list = cur.exchanges; ex = { lines: [] }; list.push(ex); groups.push(cur); continue; }
    if (t.startsWith('>')) {
      const n = t.replace(/^>\s*/, ''); let mm;
      if ((mm = n.match(/^Level:\s*(.+)$/i))) cur.level = mm[1].trim();
      else if ((mm = n.match(/^Grammar:\s*(.+)$/i))) cur.grammar.push({ rule: '', text: mm[1].trim(), example: '' });
      else cur.notes.push(n);
      continue;
    }
    const k = (t.match(/^([QARGVM]):\s*/) || [null, 'A'])[1];
    const p = t.replace(/^[QARGVM]:\s*/, '').split('|').map(s => s.trim());
    if (k === 'G') { if (p[0]) cur.grammar.push({ rule: p[0], text: p[1] || '', example: p[2] || '' }); continue; }
    if (k === 'V') { if (p[0]) cur.vocab.push({ de: p[0], en: p[1] || '', note: p[2] || '' }); continue; }
    if (k === 'M') { addMistake(p[0], p[1], p[2], ''); continue; }
    if (p[0]) {
      ex.lines.push({ k, de: p[0], en: p[1] || '', note: p[2] || '' });
      for (const mm of (p[2] || '').matchAll(/["“„]([^"”“]+)["”“]\s+corrected to\s+["“„]([^"”“]+)["”“]/g)) addMistake(mm[1], mm[2], '', p[0]);
    }
  }
  groups.forEach(g => {
    g.exchanges = g.exchanges.filter(e => e.lines.length); g.level = g.level || baseLevel;
    for (const lv of Object.keys(g.versions)) { g.versions[lv] = g.versions[lv].filter(e => e.lines.length); if (!g.versions[lv].length) delete g.versions[lv]; }
  });
  return {
    id: file.replace(/\.md$/, ''),
    title: meta.title || file,
    date: meta.date || file.slice(0, 10),
    topic: meta.topic || '',
    groups: groups.filter(g => g.exchanges.length || g.grammar.length || g.vocab.length || g.mistakes.length)
  };
}

const entries = fs.readdirSync(dir).filter(f => f.endsWith('.md'))
  .map(f => parse(f, fs.readFileSync(path.join(dir, f), 'utf8')))
  .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(entries));
const mp = path.join(dir, 'merges.json');
fs.writeFileSync(path.join(out, 'merges.json'), fs.existsSync(mp) ? fs.readFileSync(mp, 'utf8') : '[]');
console.log(`Built ${entries.length} entries`);
