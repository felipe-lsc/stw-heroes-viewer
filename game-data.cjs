require('./catalog.js');

const catalogKeys = new Set(CATALOG.heroes.map(hero => 'heroes/' + hero.id));
const source = 'https://pennydb.net';
const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ' };

function plainText(html = '') {
  return html.replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, entity) => {
    if (!entity.startsWith('#')) return entities[entity] ?? whole;
    const code = entity.startsWith('#x') ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  }).replace(/\s+/g, ' ').trim();
}

function section(html, heading) {
  return html.match(new RegExp(`<h3[^>]*>${heading}<\\/h3>([\\s\\S]*?)<\\/section>`))?.[1] ?? '';
}

function readPerks(html) {
  return [...section(html, 'Perks').matchAll(/<dt[^>]*>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd><dd[^>]*>(.*?)<\/dd>/gs)]
    .map(([, role, name, description]) => ({
      role: plainText(role), name: plainText(name), description: plainText(description)
    }));
}

function readAbilities(html) {
  return [...section(html, 'Abilities').matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map(([, body]) => ({
    name: plainText(body.match(/<span[^>]*>(.*?)<\/span>/s)?.[1]),
    icon: body.match(/src="(https:\/\/pennydb\.plingindigo\.org\/images\/abilities\/[^"\s]+)"/)?.[1]
  })).filter(ability => ability.name);
}

function parseDetails(html) {
  const panels = [...html.matchAll(/<div id="panel-([a-z]+)" role="tabpanel"[^>]*>/gi)];
  if (!panels.length) throw new Error('No game data found on the detail page.');
  const variants = {};
  for (const [index, panel] of panels.entries()) {
    const body = html.slice(panel.index + panel[0].length, panels[index + 1]?.index ?? html.indexOf('<footer'));
    variants[panel[1]] = {
      perks: readPerks(body), abilities: readAbilities(body)
    };
  }
  return {
    description: plainText(html.match(/<h1[^>]*>.*?<\/h1><p[^>]*>(.*?)<\/p>/s)?.[1]),
    variants
  };
}

const detailCache = new Map();
const pendingDetails = new Map();

async function getDetails(key) {
  const saved = detailCache.get(key);
  if (saved?.expires > Date.now()) return saved.data;
  if (pendingDetails.has(key)) return pendingDetails.get(key);
  const lookup = (async () => {
    const result = await fetch(`${source}/stw-db/${key}`, { redirect: 'error', signal: AbortSignal.timeout(9000) });
    if (!result.ok) throw new Error('Detail lookup unavailable.');
    const data = parseDetails(await result.text());
    detailCache.set(key, { data, expires: Date.now() + 24 * 60 * 60 * 1000 });
    return data;
  })();
  pendingDetails.set(key, lookup);
  try { return await lookup; }
  finally { pendingDetails.delete(key); }
}

async function handleGameData(request, response, url) {
  const id = url.pathname.match(/^\/api\/heroes\/([^/]+)$/)?.[1];
  if (!id) return false;
  const key = `heroes/${id}`;
  const send = (status, data) => response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': key && status === 200 ? 'public, max-age=3600' : 'no-store'
  }).end(JSON.stringify(data));
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    send(405, { error: 'Method not allowed.' });
  } else if (key && !catalogKeys.has(key)) send(404, { error: 'Hero not found.' });
  else {
    try {
      send(200, await getDetails(key));
    } catch {
      send(503, { error: 'Hero data is temporarily unavailable.' });
    }
  }
  return true;
}

module.exports = { handleGameData, parseDetails };
