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
  // groups -> exchanges (separated by blank lines) -> lines tagged Q: / A: / R:
  let ex = { lines: [] };
  let cur = { title: '', notes: [], exchanges: [ex] };
  const groups = [cur];
  for (const line of body.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) { if (ex.lines.length) { ex = { lines: [] }; cur.exchanges.push(ex); } continue; }
    if (t.startsWith('##')) {
      cur = { title: t.replace(/^#+\s*/, ''), notes: [], exchanges: [] };
      ex = { lines: [] }; cur.exchanges.push(ex); groups.push(cur); continue;
    }
    if (t.startsWith('>')) { cur.notes.push(t.replace(/^>\s*/, '')); continue; }
    const k = (t.match(/^([QAR]):\s*/) || [null, 'A'])[1];
    const p = t.replace(/^[QAR]:\s*/, '').split('|').map(s => s.trim());
    if (p[0]) ex.lines.push({ k, de: p[0], en: p[1] || '', note: p[2] || '' });
  }
  groups.forEach(g => { g.exchanges = g.exchanges.filter(e => e.lines.length); });
  return {
    id: file.replace(/\.md$/, ''),
    title: meta.title || file,
    date: meta.date || file.slice(0, 10),
    topic: meta.topic || '',
    groups: groups.filter(g => g.exchanges.length)
  };
}

const entries = fs.readdirSync(dir).filter(f => f.endsWith('.md'))
  .map(f => parse(f, fs.readFileSync(path.join(dir, f), 'utf8')))
  .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(entries));
console.log(`Built ${entries.length} entries`);
