// AP Police Portal server: Express + SQLite (better-sqlite3)
const express = require('express');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const PORT = process.env.PORT || 3000;
// DB_PATH is /data/portal.db on Render. That mounted disk keeps records/photos available across devices and redeploys.
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'portal.db');
const STATION_CODE = 'old guntur a.p';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS persons (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    age TEXT,
    gender TEXT,
    address TEXT,
    area TEXT,
    details TEXT,
    maps_link TEXT,
    photo TEXT,
    created_at INTEGER NOT NULL
  );
`);
// Migrations: ensure photo column exists (rename from legacy qr_image if needed)
try { db.prepare('SELECT photo FROM persons LIMIT 1').get(); }
catch {
  try {
    db.prepare('SELECT qr_image FROM persons LIMIT 1').get();
    db.exec('ALTER TABLE persons RENAME COLUMN qr_image TO photo');
  } catch { db.exec('ALTER TABLE persons ADD COLUMN photo TEXT'); }
}

const app = express();
app.use(express.json({ limit: '12mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/login', (req, res) => {
  const code = String((req.body && req.body.code) || '').trim().toLowerCase();
  if (code !== STATION_CODE) return res.status(401).json({ error: 'Invalid station code' });
  res.json({ ok: true, station: 'Old Guntur A.P' });
});

app.get('/api/persons', (_, res) => {
  const rows = db.prepare('SELECT * FROM persons ORDER BY created_at DESC').all();
  res.json(rows.map(mapRow));
});

app.post('/api/persons', (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'Name required' });
  const id = (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  db.prepare(`INSERT INTO persons
    (id,name,phone,age,gender,address,area,details,maps_link,photo,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, b.name, b.phone || '', b.age || '', b.gender || '',
      b.address || '', b.area || '', b.details || '', b.mapsLink || '',
      b.photo || '', Date.now()
    );
  res.json({ id });
});


app.put('/api/persons/:id', (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'Name required' });
  const result = db.prepare(`UPDATE persons SET
    name = ?, phone = ?, age = ?, gender = ?, address = ?, area = ?, details = ?, maps_link = ?, photo = ?
    WHERE id = ?`).run(
      b.name, b.phone || '', b.age || '', b.gender || '',
      b.address || '', b.area || '', b.details || '', b.mapsLink || '',
      b.photo || '', req.params.id
    );
  if (!result.changes) return res.status(404).json({ error: 'Record not found' });
  res.json({ ok: true });
});

app.delete('/api/persons/:id', (req, res) => {
  db.prepare('DELETE FROM persons WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

function mapRow(r) {
  return {
    id: r.id, name: r.name, phone: r.phone, age: r.age, gender: r.gender,
    address: r.address, area: r.area, details: r.details,
    mapsLink: r.maps_link, photo: r.photo || '', createdAt: r.created_at
  };
}

app.get('/p/:id', (req, res) => {
  const r = db.prepare('SELECT * FROM persons WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).send(notFound());
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(renderProfile(mapRow(r)));
});

app.get('/', (_, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/dashboard', (_, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));

// Landing page after scanning: shows "View" button only
app.get('/view/:id', (req, res) => {
  const r = db.prepare('SELECT id, name, photo FROM persons WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).send(notFound());
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>AP Police — ${esc(r.name)}</title><link rel="stylesheet" href="/style.css"/></head>
<body class="profile-body tricolor-bg"><div class="flag-bg" aria-hidden="true"><span class="shine"></span></div>
<header class="topbar"><img src="/logo.png" class="logo-sm" alt=""/><h1>AP Police Portal</h1></header>
<main class="profile-main"><div class="profile-card" style="text-align:center">
${r.photo ? `<img src="${esc(r.photo)}" class="profile-photo" alt=""/>` : `<img src="/logo.png" class="profile-logo" alt=""/>`}
<h2 class="profile-name">${esc(r.name)}</h2>
<p class="muted">Tap below to view full profile and location.</p>
<a class="btn primary block view-btn" href="/p/${esc(r.id)}">View</a>
</div></main></body></html>`);
});

function notFound() {
  return '<h1 style="font-family:sans-serif;text-align:center;margin-top:40px">Record not found</h1>';
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function renderProfile(p) {
  const maps = p.mapsLink || '';
  // Embed map preview
  const mapsEmbed = maps
    ? `<iframe class="map-frame" src="https://maps.google.com/maps?q=${encodeURIComponent(maps.replace(/^.*[?&]q=/,'').split('&')[0] || maps)}&output=embed" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`
    : '';
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(p.name)} — AP Police Profile</title>
<link rel="stylesheet" href="/style.css" />
</head><body class="profile-body tricolor-bg">
<div class="flag-bg" aria-hidden="true"><span class="shine"></span></div>
<header class="topbar">
  <img src="/logo.png" alt="AP Police" class="logo-sm" />
  <h1>AP Police — Profile</h1>
</header>
<main class="profile-main">
  <div class="profile-card">
    ${p.photo ? `<img src="${esc(p.photo)}" alt="${esc(p.name)}" class="profile-photo" />` : `<img src="/logo.png" alt="AP Police" class="profile-logo" />`}
    <h2 class="profile-name">${esc(p.name)}</h2>
    <div class="rows">
      <div class="row"><span>Mobile</span><b>${esc(p.phone) || '-'}</b></div>
      <div class="row"><span>Age</span><b>${esc(p.age) || '-'}</b></div>
      <div class="row"><span>Gender</span><b>${esc(p.gender) || '-'}</b></div>
      <div class="row"><span>Address</span><b>${esc(p.address) || '-'}</b></div>
      <div class="row"><span>Area</span><b>${esc(p.area) || '-'}</b></div>
      <div class="row"><span>Details</span><b>${esc(p.details) || '-'}</b></div>
    </div>
    ${mapsEmbed}
    ${maps ? `<a class="location-btn" href="${esc(maps)}" target="_blank" rel="noopener">
      <span class="pin">📍</span> Open in Google Maps
    </a>` : ''}
  </div>
</main>
</body></html>`;
}

app.listen(PORT, () => console.log('AP Police Portal running on :' + PORT + ' (db: ' + DB_PATH + ')'));
