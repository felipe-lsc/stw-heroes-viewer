'use strict';

const iconPaths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  user: '<circle cx="12" cy="8" r="3.3"/><path d="M5 21v-2a7 5 0 0 1 14 0v2"/>',
  sparkles: '<path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2Zm6 13 1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1L18 15Z"/>',
  link: '<path d="M10 13.5a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7l-2 2m.4 4.3a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l2-2"/>',
  'arrow-right': '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  missing: '<circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/><path d="M9 12h6"/>',
  copies: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2"/>',
  heroes: '<path d="M12 22c5-2.7 8-6 8-11V5l-8-3-8 3v6c0 5 3 8.3 8 11Z"/><path d="m12 7 1.3 2.6 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4L12 7Z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  sort: '<path d="M5 6h14M5 12h10M5 18h6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>'
};

function icon(name) {
  if (name === 'grid') return '<img class="game-icon" src="assets/game/stw-all-items.png" alt="">';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
}

for (const element of document.querySelectorAll('[data-icon]')) {
  element.innerHTML = icon(element.dataset.icon);
}

const rarityRank = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
const heroKey = hero => 'heroes/' + hero.id;
const catalogIndex = new Map(CATALOG.heroes.map(hero => [heroKey(hero), hero]));
const legacyStorageKey = 'homebase-library-v1';
const storageKey = 'homebase-collections-v2';
const pageSize = 24;
const state = { class: '', filter: 'all', rarity: '', search: '', sort: 'name' };
const releaseDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const releaseMonthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const formatRelease = date => date.length === 7
  ? releaseMonthFormat.format(new Date(date + '-01'))
  : releaseDateFormat.format(new Date(date));

function makeSampleProfile() {
  const items = Object.create(null);
  CATALOG.heroes.forEach((item, index) => {
    const owned = index < 3 || index % 8 < 3;
    const copies = Number(owned);
    if (copies) {
      items[heroKey(item)] = {
        copies,
        tier: index < 2 ? 5 : 1 + (index * 7) % 5,
        superchargers: index === 1 ? 5 : 0,
        power: index < 3 ? [130, 144, 20][index] : null
      };
    }
  });
  return { name: 'Sample collection', items };
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 9999;
}

function progressFields(entry) {
  const fields = {};
  for (const [name, min, max] of [['tier', 1, 5], ['superchargers', 0, 5], ['power', 1, 999]]) {
    const value = entry[name];
    if (value != null && (!Number.isSafeInteger(value) || value < min || value > max)) {
      throw new Error(`Enter a whole number between ${min} and ${max} for ${name}, or leave it blank.`);
    }
    fields[name] = value ?? null;
  }
  if (fields.superchargers > 0) {
    if (fields.tier != null && fields.tier !== 5) throw new Error('Superchargers require a five-star item.');
    fields.tier = 5;
  }
  return fields;
}

function parseProfile(data) {
  if (!data || data.version !== 1 || typeof data.name !== 'string' || !data.name.trim() ||
      data.name.trim().length > 40 || !data.items || typeof data.items !== 'object' || Array.isArray(data.items)) {
    throw new Error('Use a STW Heroes Viewer JSON file with a name and an items object.');
  }
  const items = Object.create(null);
  for (const [key, entry] of Object.entries(data.items)) {
    // Older backups may contain retired inventory categories. Keep their hero records.
    if (/^(?:weapons|traps)\//.test(key)) continue;
    if (!catalogIndex.has(key)) throw new Error(`Unknown catalog ID "${key}". Check the item ID and try again.`);
    if (!entry || !isCount(entry.copies ?? 0)) {
      throw new Error(`"${key}" needs a whole-number copies count between 0 and 9999.`);
    }
    if (entry.copies) {
      items[key] = {
        copies: 1, ...progressFields(entry)
      };
    }
  }
  return { name: data.name.trim(), items };
}

function readCollections() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const { activeId, entries } = JSON.parse(saved);
      return { activeId, entries: entries.map(({ id, profile }) => ({ id, profile: { version: 1, ...parseProfile({ ...profile, version: 1 }) } })) };
    }
    const legacy = localStorage.getItem(legacyStorageKey);
    if (legacy) return { activeId: 'original', entries: [{ id: 'original', profile: { version: 1, ...parseProfile(JSON.parse(legacy)) } }] };
  } catch {
    // The catalog remains usable if browser storage is unavailable.
  }
  return { activeId: null, entries: [] };
}

function writeCollections(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    throw new Error('Your browser couldn’t save this collection. Check that site storage is enabled and try again.');
  }
  collections = next;
  personalProfile = activeProfile(next);
  previewSample = false;
  try { localStorage.removeItem(legacyStorageKey); } catch { /* The new storage takes precedence. */ }
}

function currentCollections() {
  const latest = readCollections();
  if (latest.activeId !== collections.activeId) throw new Error('The active collection changed in another tab. Reopen this dialog.');
  return latest;
}

function storeProfile(nextProfile, create = false) {
  const latest = currentCollections();
  const id = create || !latest.activeId ? crypto.randomUUID() : latest.activeId;
  const entry = { id, profile: { version: 1, ...nextProfile } };
  const entries = latest.entries.some(item => item.id === id)
    ? latest.entries.map(item => item.id === id ? entry : item)
    : [...latest.entries, entry];
  writeCollections({ activeId: id, entries });
}

const sampleProfile = makeSampleProfile();
const activeProfile = data => data.entries.find(entry => entry.id === data.activeId)?.profile ?? null;
let collections = readCollections();
let personalProfile = activeProfile(collections);
let previewSample = false;
const getProfile = () => personalProfile ?? (previewSample ? sampleProfile : null);
const recordFor = (key) => getProfile()?.items[key] ?? { copies: 0 };
const byId = (id) => document.getElementById(id);
const dialog = byId('dialog');
const dialogContent = byId('dialog-content');
const cardList = byId('cards');
const more = byId('more');
let visibleItems = [];
let shownItems = 0;

const escapeHTML = (value) => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const normalizedName = name => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
const gameIcon = (src, className = '') => src ? `<img class="game-icon ${className}" src="${escapeHTML(src)}" alt="" decoding="async">` : '';
const classIcon = name => gameIcon(GAME_REFERENCE.classIcons[name]);

function renderOverview() {
  const profile = getProfile();
  const overview = byId('overview');
  overview.hidden = !profile;
  if (!profile) {
    overview.textContent = '';
    return;
  }
  const entries = Object.values(profile.items);
  const owned = entries.filter(entry => entry.copies > 0).length;

  overview.textContent = `${owned.toLocaleString()} owned · ${(catalogIndex.size - owned).toLocaleString()} missing`;
}

function availableFilters() {
  if (!getProfile()) return { all: 'All heroes' };
  return { all: 'All heroes', owned: 'Owned', missing: 'Missing' };
}

function renderControls() {
  const profile = getProfile();
  const filters = availableFilters();
  if (!Object.hasOwn(filters, state.filter)) state.filter = 'all';
  if (!profile && ['power', 'missing'].includes(state.sort)) state.sort = 'name';
  byId('profile-label').textContent = personalProfile?.name ?? (previewSample ? 'Sample collection' : 'Catalog only');

  byId('class-filters').innerHTML = ['', ...Object.keys(GAME_REFERENCE.classIcons)].map(name => (
    '<button class="filter class-filter" type="button" data-class="' + name + '" aria-pressed="' +
    (name === state.class) + '">' + classIcon(name) + (name || 'All classes') + '</button>'
  )).join('');
  const filterBar = byId('filters');
  filterBar.hidden = Object.keys(filters).length <= 1;
  filterBar.innerHTML = Object.entries(filters).map(([filter, label]) =>
    `<button class="filter" type="button" data-filter="${filter}" aria-pressed="${filter === state.filter}">${label}</button>`
  ).join('');
  byId('search').value = state.search;
  byId('sort').value = state.sort;
  byId('sort').querySelector('[value="power"]').disabled = !profile;
  byId('sort').querySelector('[value="missing"]').disabled = !profile;
}

function matchesFilter(entry) {
  switch (state.filter) {
    case 'owned': return entry.copies > 0;
    case 'missing': return entry.copies === 0;
    default: return true;
  }
}


function chargedStars({ superchargers, power }) {
  return superchargers ?? (power === 144 ? 5 : 0);
}

function upgradeStars({tier, superchargers, power}) {
  const count = tier ?? (power >= 130 ? 5 : 0);
  const blue = chargedStars({ superchargers, power });
  const stars = Array.from({length: 5}, (_, i) =>
    '<span aria-hidden="true" class="' + (i < blue ? 'star-charged' : i < count ? 'star-filled' : '') + '">★</span>').join('');
  return `<span class="upgrade-stars${blue === 5 ? ' stars-fully-charged' : ''}" aria-label="${Math.max(count, blue)} evolution stars, ${blue} supercharged">${stars}</span>`;
}

function card(item, rarity = state.rarity || item.rarities.at(-1), preview = false) {
  const key = heroKey(item);
  const entry = recordFor(key);
  const rarityClass = rarity.toLowerCase();
  const {copies} = entry;
  const progress = entry;
  const tag = preview ? 'article' : 'button';
  const image = item.local ? `assets/cards/heroes-${item.id}.png` : item.image;
  return `<div class="card-slot${preview ? ' card-preview-slot' : ''}"><${tag}${preview ? '' : ' type="button"'} class="card tier-${rarityClass}${!preview && getProfile() && !copies ? ' is-missing' : ''}${copies && chargedStars(progress) === 5 ? ' is-fully-charged' : ''}" data-key="${key}">
    <div class="card-art hero">
      <span class="card-foil" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="card-fallback" hidden>${classIcon(item.type)}</span>
      <img src="${escapeHTML(image)}" alt=""${preview ? '' : ' loading="lazy"'}>
      ${progress.power ? `<span class="card-power" aria-label="Power rating ${progress.power}">${icon('bolt')} ${progress.power}</span>` : ''}
    </div>
    <span class="card-body">
      <span class="card-name" title="${escapeHTML(item.name)}">${escapeHTML(item.name)}</span>
      <span class="card-meta"><span class="card-class">${classIcon(item.type)}${escapeHTML(item.type)}</span><span class="rarity ${rarityClass}">${rarity}</span></span>
      <span class="card-upgrades">${upgradeStars(progress)}</span>
    </span>
  </${tag}></div>`;
}

function renderCards() {
  const query = state.search.trim().toLowerCase();
  visibleItems = CATALOG.heroes.filter(item => matchesFilter(recordFor(heroKey(item))) &&
    (!state.class || item.type === state.class) &&
    (!state.rarity || item.rarities.includes(state.rarity)) &&
    `${item.name} ${item.type} ${item.rarities.join(' ')}`.toLowerCase().includes(query));
  const nameOrder = (a, b) => a.name.localeCompare(b.name);
  const dateOrder = (a, b, newest) => {
    const first = RELEASE_DATES[heroKey(a)]?.date;
    const second = RELEASE_DATES[heroKey(b)]?.date;
    if (!first || !second) return Number(!first) - Number(!second);
    return newest ? second.localeCompare(first) : first.localeCompare(second);
  };
  const comparators = {
    name: nameOrder,
    'name-desc': (a, b) => nameOrder(b, a),
    type: (a, b) => a.type.localeCompare(b.type),
    power: (a, b) => (recordFor(heroKey(b)).power ?? 0) - (recordFor(heroKey(a)).power ?? 0),
    released: (a, b) => dateOrder(a, b, true),
    oldest: (a, b) => dateOrder(a, b, false),
    rarity: (a, b) => rarityRank.indexOf(b.rarities.at(-1)) - rarityRank.indexOf(a.rarities.at(-1)),
    missing: (a, b) => Number(Boolean(recordFor(heroKey(a)).copies)) - Number(Boolean(recordFor(heroKey(b)).copies))
  };
  const compare = comparators[state.sort];
  if (compare) visibleItems.sort((a, b) => compare(a, b) || nameOrder(a, b));
  shownItems = 0;
  cardList.innerHTML = visibleItems.length
    ? ''
    : `<div class="empty">${query || state.rarity || (state.class) ? 'No heroes match your filters.'
      : 'There are no heroes in this view.'}</div>`;
  appendCards();
}

function appendCards() {
  const next = visibleItems.slice(shownItems, shownItems + pageSize);
  if (next.length) cardList.insertAdjacentHTML('beforeend', next.map(item => card(item)).join(''));
  shownItems += next.length;
  const total = visibleItems.length.toLocaleString();
  byId('results').textContent = shownItems < visibleItems.length
    ? `${shownItems.toLocaleString()} of ${total} heroes`
    : `${total} ${visibleItems.length === 1 ? 'hero' : 'heroes'}`;
  more.hidden = shownItems >= visibleItems.length;
}

function render() {
  renderControls();
  renderOverview();
  renderCards();
}

function showDialog(content, { heroPreview = false } = {}) {
  dialog.classList.toggle('hero-preview-dialog', heroPreview);
  dialogContent.innerHTML = content;
  if (!dialog.open) dialog.showModal();
  dialogContent.scrollTop = 0;
  if (heroPreview) {
    byId('dialog-title').focus({ preventScroll: true });
    return;
  }
  dialogContent.querySelector('input:not([type="file"]), button')?.focus();
}

function showScreenshotHelp() {
  dialog.classList.remove('inspector');
  showDialog(`<h2 id="dialog-title">Screenshot tips</h2>
    <ol class="help-steps">
      <li>Set the game language to <strong>English</strong>.</li>
      <li>Open <strong>Heroes</strong> and choose <strong>Sort by Name</strong>.</li>
      <li>Uncheck <strong>Prioritize Favorites</strong> so the list stays alphabetical.</li>
      <li>Capture the full Heroes screen, then paste it here (CTRL + V) or use <strong>Scan screenshots</strong>.</li>
    </ol>
    <p>English names and alphabetical order help the scanner identify heroes.</p>
    <button class="button button-dark" id="help-done" type="button">Got it</button>`);
  byId('help-done').addEventListener('click', () => dialog.close());
}

function showFirstVisitHelp() {
  const key = 'stw-heroes-screenshot-help-seen';
  try {
    if (localStorage.getItem(key)) return;
  } catch { /* Help is still available when storage is disabled. */ }
  showScreenshotHelp();
  try { localStorage.setItem(key, '1'); } catch { /* The popup can still be dismissed. */ }
}

function reportError(error) {
  const message = byId('form-error');
  message.textContent = error.message;
  message.hidden = false;
}

const errorMarkup = '<div id="form-error" class="form-error" role="alert" hidden></div>';

function exportProfile(profile) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, ...profile }, null, 2)], { type: 'application/json' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: 'stw-heroes-collection.json' });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openProfile() {
  dialog.classList.remove('inspector');
  showDialog(`<h2 id="dialog-title">Collections</h2>
    ${collections.entries.length ? `<label class="dialog-field">Active collection<select id="switch-collection">
      ${collections.entries.map(({ id, profile }) => `<option value="${escapeHTML(id)}"${id === collections.activeId ? ' selected' : ''}>${escapeHTML(profile.name)}</option>`).join('')}
    </select></label>` : ''}
        <form id="create-profile">
          <label class="dialog-field">New collection name<input name="name" type="text" required maxlength="40" placeholder="My Heroes"></label>
          <button type="submit" class="button button-dark">Create collection</button>
        </form>
    <div class="dialog-actions">
      <button id="import-button" class="button button-outline" type="button">${icon('upload')} Import as new collection</button>
      ${personalProfile ? '<button id="export-button" class="button button-outline" type="button">Export JSON</button>' : ''}
      ${!personalProfile ? `<button id="sample-button" class="button button-outline" type="button">${previewSample ? 'Exit sample' : 'View sample collection'}</button>` : ''}
      <input id="import-file" type="file" accept=".json,application/json" hidden>
    </div>
    ${personalProfile ? '<button id="delete-collection" class="button button-outline collection-delete" type="button">Delete current collection</button>' : ''}
    ${errorMarkup}
    <details><summary>JSON template</summary>
      <button id="download-template" type="button" class="text-button">Download JSON template</button></details>`);
  byId('sample-button')?.addEventListener('click', () => {
    previewSample = !previewSample;
    render();
    dialog.close();
  });
  byId('create-profile')?.addEventListener('submit', event => {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name').trim();
    if (!name) return reportError(new Error('Enter a collection name.'));
    try {
      storeProfile({ name, items: Object.create(null) }, true);
      render();
      dialog.close();
    } catch (error) {
      reportError(error);
    }
  });
  byId('switch-collection')?.addEventListener('change', event => {
    try {
      const latest = currentCollections();
      writeCollections({ ...latest, activeId: event.target.value });
      render();
      openProfile();
    } catch (error) { reportError(error); }
  });
  byId('delete-collection')?.addEventListener('click', () => {
    if (!window.confirm(`Delete “${personalProfile.name}” and its saved heroes? This can’t be undone.`)) return;
    try {
      const latest = currentCollections();
      const entries = latest.entries.filter(entry => entry.id !== latest.activeId);
      writeCollections({ activeId: entries[0]?.id ?? null, entries });
      render();
      openProfile();
    } catch (error) { reportError(error); }
  });
  byId('import-button').addEventListener('click', () => byId('import-file').click());
  byId('export-button')?.addEventListener('click', () => exportProfile(personalProfile));
  byId('download-template').addEventListener('click', () => exportProfile({
    name: 'My Heroes',
    items: {
      'heroes/rescue-trooper-ramirez': { copies: 0 },
    }
  }));
  byId('import-file').addEventListener('change', async event => {
    const input = event.currentTarget;
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    try {
      if (file.size > 2_000_000) throw new Error('Choose a collection JSON under 2 MB.');
      let data;
      try {
        data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      } catch {
        throw new Error('This file is not valid JSON.');
      }
      const imported = parseProfile(data);
      if (!input.isConnected || !dialog.open) return;
      storeProfile(imported, true);
      state.filter = 'all';
      render();
      dialog.close();
    } catch (error) {
      if (input.isConnected && dialog.open) reportError(error);
    }
  });
}

function detailEntries(title, entries) {
  if (!entries.length) return '';
  return `<section class="reference-section"><h3>${title}</h3>
    <ul class="reference-list">${entries.map(entry => `<li>
      ${entry.perk ? `<span class="perk-symbol" aria-hidden="true">${icon('sparkles')}${gameIcon(entry.icon)}</span>` : gameIcon(entry.icon)}
      <div>${entry.role ? `<small>${escapeHTML(entry.role)}</small>` : ''}
        <strong>${escapeHTML(entry.name)}</strong>
        ${entry.description ? `<p>${escapeHTML(entry.description)}</p>` : ''}
      </div>
    </li>`).join('')}</ul></section>`;
}

function renderReference(panel, data, key, rarity) {
  const variant = data.variants[rarity] ?? Object.values(data.variants)[0];
  if (!variant) return;
  const team = GAME_REFERENCE.heroInfo[key]?.team;
  const cleanPerkName = name => normalizedName(name.replace(/\s*\+$/, ''));
  const abilities = variant.abilities.map(ability => ({
    ...GAME_REFERENCE.abilities[normalizedName(ability.name)], ...ability,
    icon: ability.icon || GAME_REFERENCE.abilities[normalizedName(ability.name)]?.icon
  }));
  const perks = variant.perks.map(perk => ({
    ...perk, icon: GAME_REFERENCE.perkIcons[cleanPerkName(perk.name)]?.icon, perk: true
  }));
  panel.innerHTML = `${data.description ? `<p class="item-flavor">${escapeHTML(data.description)}</p>` : ''}
    ${detailEntries('Hero perks', perks)}${detailEntries('Abilities', abilities)}
    ${detailEntries('Team perk', team ? [team] : [])}`;
}

async function loadReference(item, key) {
  const panel = byId('hero-reference');
  const options = byId('reference-rarity');
  const documented = GAME_REFERENCE.heroInfo[key]?.details;
  if (documented) {
    const renderDocumented = () => renderReference(panel, documented, key, options.value);
    renderDocumented();
    options.addEventListener('change', renderDocumented);
    return;
  }
  try {
    const response = await fetch(`/api/heroes/${item.id}`, { signal: AbortSignal.timeout(11000) });
    if (!response.ok) throw new Error('Hero unavailable');
    const data = await response.json();
    if (!panel.isConnected || !dialog.open) return;
    renderReference(panel, data, key, options.value);
    options.addEventListener('change', () => renderReference(panel, data, key, options.value));
  } catch {
    if (panel.isConnected && dialog.open) {
      panel.innerHTML = '<p>Hero details are unavailable.</p>';
    }
  }
}

function progressEditor(entry) {
  return `<div class="progress-editor">
    <label class="ownership-field"><input type="checkbox" name="copies" value="1"${entry.copies ? ' checked' : ''}> Owned</label>
    <div class="detail-fields">
      ${[['power', 'Power rating', 1, 999], ['tier', 'Evolution stars', 1, 5], ['superchargers', 'Superchargers', 0, 5]]
        .map(([name, label, min, max]) => `<label class="dialog-field">${label}<input type="number" name="${name}" min="${min}" max="${max}" step="1" value="${entry[name] ?? ''}" placeholder="Optional"></label>`).join('')}
    </div></div>`;
}

function openDetails(key, edit = false) {
  const item = catalogIndex.get(key);
  if (!item) return;
  const entry = recordFor(key);
  const released = RELEASE_DATES[key];
  const location = GAME_REFERENCE.collectionBookPaths[item.id];
  const referenceSource = GAME_REFERENCE.heroInfo[key]?.source;
  const selected = item.rarities.includes(state.rarity) ? state.rarity : item.rarities.at(-1);
  dialog.classList.add('inspector');
  showDialog(`<div class="hero-inspector">
    <div id="hero-preview">${card(item, selected, true)}</div>
    <div class="hero-inspector-details">
      <header class="inspect-heading"><h2 id="dialog-title" tabindex="-1">${escapeHTML(item.name)}</h2>
        <div class="inspect-meta">
        <p class="card-class">${classIcon(item.type)}${escapeHTML(item.type)}</p>
        <label class="variant-choice">Rarity <select id="reference-rarity">${[...item.rarities].reverse()
          .map(rarity => `<option${rarity === selected ? ' selected' : ''}>${rarity}</option>`).join('')}</select></label>
        </div>
        <p class="release-info">${released
          ? `Released <time datetime="${released.date}">${formatRelease(released.date)}</time> · <a href="${escapeHTML(released.source)}" target="_blank" rel="noopener noreferrer">Source</a>`
          : 'Release date unverified'}</p>
        <p class="book-location"><strong>Collection Book</strong><span>${location ? escapeHTML(location.join(' › ')) : 'Location unverified'}</span></p>
      </header>
    <div id="hero-reference" aria-live="polite"><p>Loading hero details…</p></div>
    <details class="tracking-editor"${edit ? ' open' : ''}><summary>Edit collection</summary>
      ${`<form id="edit-hero">
        ${progressEditor(entry)}
        <div class="tracking-actions"><button type="submit" class="button button-dark">${icon('check')} Save progress</button></div>
      </form>`}
      ${errorMarkup}
    </details>
    <details><summary>Catalog ID for import</summary><p><code>${escapeHTML(key)}</code></p></details>
    <a class="detail-link" href="${escapeHTML(referenceSource ?? `https://pennydb.net/stw-db/${key}`)}" target="_blank" rel="noopener noreferrer">${referenceSource ? 'Hero details in the update notes' : 'Hero details on PennyDB'}</a>
    </div></div>`, { heroPreview: true });
  loadReference(item, key);
  byId('reference-rarity').addEventListener('change', event => {
    byId('hero-preview').innerHTML = card(item, event.target.value, true);
  });
  byId('edit-hero')?.addEventListener('submit', event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const copies = Number(values.get('copies'));
    if (!isCount(copies)) return reportError(new Error('Enter whole numbers between 0 and 9999.'));
    try {
      const items = { ...activeProfile(currentCollections())?.items };
      const progressNames = ['tier', 'power', 'superchargers'];
      const valuesByName = Object.fromEntries(progressNames.map(name => [name, values.get(name) ? Number(values.get(name)) : null]));
      if (copies) items[key] = {
        copies, ...progressFields(valuesByName)
      };
      else delete items[key];
      storeProfile({ name: personalProfile?.name ?? 'My Heroes', items });
      renderOverview();
      renderCards();
      dialog.close();
      byId('cards').querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
    } catch (error) {
      reportError(error);
    }
  });
}

function catalogOptions(keys) {
  return keys.map(key => `<option value="${escapeHTML(key)}">${escapeHTML(catalogIndex.get(key).name)}</option>`).join('');
}

function openManualItem() {
  dialog.classList.remove('inspector');
  showDialog(`<h2 id="dialog-title">Add or edit a hero</h2>
    <label class="dialog-field">Search heroes<input id="manual-search" type="search" autocomplete="off"></label>
    <label class="dialog-field">Catalog item<select id="manual-result" size="8"></select></label>
    <button class="button button-dark" id="manual-open" type="button">Edit selected item</button>`);
  const search = byId('manual-search');
  const results = byId('manual-result');
  const button = byId('manual-open');
  function showMatches() {
    const query = search.value.trim().toLowerCase();
    const matches = [...catalogIndex].filter(([, item]) => item.name.toLowerCase().includes(query))
      .sort((a, b) => a[1].name.localeCompare(b[1].name));
    results.innerHTML = catalogOptions(matches.map(([key]) => key));
    results.selectedIndex = matches.length ? 0 : -1;
    button.disabled = !matches.length;
  }
  search.addEventListener('input', showMatches);
  button.addEventListener('click', () => { if (results.value) openDetails(results.value, true); });
  results.addEventListener('dblclick', () => button.click());
  search.addEventListener('keydown', event => { if (event.key === 'Enter') button.click(); });
  showMatches();
}

function saveScannedRows(rows) {
  const profile = activeProfile(currentCollections()) ?? { name: 'My Heroes', items: {} };
  const result = mergeScreenshotRows(profile.items, rows.filter(row => catalogIndex.has(row.key)));
  if (result.added || result.upgraded) {
    storeProfile({ ...profile, items: result.items });
    render();
  }
  return `${result.added} added · ${result.upgraded} upgraded · ${result.skipped} unchanged`;
}

const portraitStorage = 'homebase-portraits-v1';
function readPortraits() {
  try {
    const entries = JSON.parse(localStorage.getItem(portraitStorage) || '[]');
    return entries.filter(entry => catalogIndex.has(entry?.key) &&
      /^[A-Za-z0-9+/]{428}$/.test(entry.fingerprint)).slice(-1200);
  } catch { return []; }
}

function applyPortraits(result) {
  const examples = readPortraits();
  let learned = 0;
  for (const row of result.rows) {
    if (row.confirmedTitle || !row.fingerprint) continue;
    const key = matchPortrait(examples, row.fingerprint, id => {
      const item = catalogIndex.get(id);
      return (!row.traits.type || item.type === row.traits.type) &&
        (!row.traits.rarity || item.rarities.includes(row.traits.rarity));
    });
    if (!key) continue;
    row.matches = [key, ...row.matches.filter(id => id !== key)];
    if (row.reliablePower && row.power) {
      row.confident = true;
      learned++;
    }
  }
  return learned;
}

function reviewNameRanges(result) {
  if (!result.sortedByName) return;
  const nameFor = key => scanName(catalogIndex.get(key).name);
  // Include local portrait matches, which become available after the server scan.
  let previous;
  const pending = [];
  for (const row of result.rows) {
    if (!row.confident && !row.confirmedTitle) {
      pending.push(row);
      continue;
    }
    const next = row.matches[0];
    if (!nameFor(next)) continue;
    if (previous && nameFor(previous) <= nameFor(next)) {
      for (const unknown of pending) unknown.nameBounds = [previous, next];
    }
    pending.length = 0;
    previous = next;
  }
}

function openScreenshotScan() {
  dialog.classList.add('inspector');
  showDialog(`<h2 id="dialog-title">Scan screenshots</h2>
    <p>Paste a Heroes screenshot or select image files.</p>
    <label class="dialog-field">Screenshots<input id="scan-files" type="file" multiple accept="image/png,image/jpeg,image/webp"></label>
    <div class="scan-memory"><span>Confirmed matches are remembered in this browser across collections.</span>
      <button class="button button-outline" id="forget-scans" type="button"></button></div>
    <p id="scan-status" role="status"></p><div id="scan-review"></div>`);
  const input = byId('scan-files');
  const status = byId('scan-status');
  const review = byId('scan-review');
  const forget = byId('forget-scans');
  function updateMemory() {
    const count = readPortraits().length;
    forget.hidden = !count;
    forget.textContent = 'Forget learned matches (' + count + ')';
  }
  updateMemory();
  forget.addEventListener('click', () => {
    if (!window.confirm('Forget all learned matches in this browser? Your collections will stay unchanged.')) return;
    try {
      localStorage.removeItem(portraitStorage);
      updateMemory();
    } catch { status.textContent = 'Could not clear learned matches.'; }
  });
  const queue = [];
  let running = false;
  let nextReviewId = 0;
  function addReview(result) {
    reviewNameRanges(result);
    const needsReview = result.rows.filter(row => !row.confident);
    if (!needsReview.length) return;
    const fallback = [...catalogIndex.keys()];
    const lists = new Map();
    const nameFor = key => scanName(catalogIndex.get(key).name);
    const choices = needsReview.map(row => {
      const [low, high] = (row.nameBounds || []).map(nameFor);
      const range = `${low || ''}:${high || ''}`;
      if (!lists.has(range)) {
        const keys = low && high ? fallback.filter(key => {
          const name = nameFor(key);
          return !name || (name >= low && name <= high);
        }) : fallback;
        lists.set(range, { id: `scan-catalog-${++nextReviewId}`, keys });
      }
      return lists.get(range);
    });
    const form = document.createElement('form');
    form.className = 'scan-review';
    form.innerHTML = `<h3>Review ${needsReview.length} matches</h3>
      ${[...lists.values()].map(({id, keys}) => `<datalist id="${id}">${keys.map(key => `<option value="${escapeHTML(catalogIndex.get(key).name)}"></option>`).join('')}</datalist>`).join('')}
      ${needsReview.map((row, i) => `<div class="scan-row">
        <img src="${escapeHTML(row.thumbnail)}" alt="Hero portrait">
        <label>${escapeHTML([row.traits?.rarity, row.traits?.type].filter(Boolean).join(" · ") || "Match")} <select class="scan-match"><option value="">Skip</option>${catalogOptions(row.matches.filter(key => choices[i].keys.includes(key)))}<option value="other">Search catalog…</option></select>
        ${row.nameBounds ? '<small class="scan-range">Between ' + row.nameBounds.map(key => escapeHTML(catalogIndex.get(key).name)).join(' and ') + '</small>' : ''}
        <input class="scan-custom" type="search" list="${choices[i].id}" placeholder="Type item name" aria-label="Catalog item name" hidden></label>
        <label>PL <input class="scan-power" type="number" min="1" max="144" step="1" value="${row.power ?? ''}"></label>
      </div>`).join('')}
      <button class="button button-dark" type="submit">Save reviewed heroes</button> <span class="scan-result" role="status"></span>`;
    form.addEventListener('change', event => {
      if (event.target.matches('.scan-match')) event.target.parentElement.querySelector('.scan-custom').hidden = event.target.value !== 'other';
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const rows = [...form.querySelectorAll('.scan-row')].map((row, i) => {
        const selected = row.querySelector('.scan-match').value;
        const name = row.querySelector('.scan-custom').value.trim().toLowerCase();
        const key = selected === 'other' ? fallback.find(id => catalogIndex.get(id).name.toLowerCase() === name) : selected;
        const { tier, superchargers, fingerprint } = needsReview[i];
        return { key, power: Number(row.querySelector('.scan-power').value), selected, fingerprint, tier, superchargers };
      });
      const resultLine = form.querySelector('.scan-result');
      if (rows.some(row => row.selected && (!row.key || !row.power))) {
        resultLine.textContent = 'Choose a hero and enter its PL, or select Skip.';
        return;
      }
      try {
        resultLine.textContent = saveScannedRows(rows);
        const confirmed = rows.filter(row => row.selected && row.fingerprint && catalogIndex.has(row.key));
        if (confirmed.length) {
          try {
            const examples = rememberPortraits(readPortraits(), confirmed);
            localStorage.setItem(portraitStorage, JSON.stringify(examples));
            updateMemory();
            resultLine.textContent += ' · ' + confirmed.length + ' remembered';
          } catch { resultLine.textContent += ' · Could not store learned matches'; }
        }
        for (const control of form.elements) control.disabled = true;
      } catch (error) { resultLine.textContent = error.message; }
    });
    review.append(form);
  }
  async function enqueue(files) {
    queue.push(...files);
    if (running) return;
    running = true;
    while (queue.length) {
      const file = queue.shift();
      if (!input.isConnected || !dialog.open) break;
      status.textContent = `Scanning ${file.name || 'pasted screenshot'}…`;
      try {
        if (file.size > 16 * 1024 * 1024) throw new Error('Choose a screenshot under 16 MB.');
        const response = await fetch('/api/scan-screenshot', { method: 'POST', body: file });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!input.isConnected || !dialog.open) break;
        const learned = applyPortraits(result);
        const rows = result.rows.filter(row => row.confident).map(row => ({
          key: row.matches[0], power: row.power, tier: row.tier, superchargers: row.superchargers
        }));
        const summary = saveScannedRows(rows);
        const message = document.createElement('p');
        message.textContent = `${file.name || 'Screenshot'} · ${result.rows.length ? summary : 'No readable heroes found'}`;
        if (result.sortedByName) {
          const narrowed = result.rows.filter(row => row.nameBounds).length;
          message.textContent += ' · Sorted by name' + (narrowed ? ' · ' + narrowed + ' narrowed by order' : '');
        }
        if (learned) message.textContent += " · " + learned + (learned === 1 ? " learned match" : " learned matches");
        review.append(message);
        addReview(result);
      } catch (error) {
        const message = document.createElement('p');
        message.textContent = `${file.name || 'Screenshot'} · ${error.message}`;
        review.append(message);
      }
    }
    status.textContent = 'Scan finished.';
    running = false;
  }
  input.addEventListener('change', () => {
    enqueue([...input.files]);
    input.value = '';
  });
  input.enqueueScreenshots = enqueue;
}

document.addEventListener('paste', event => {
  const images = [...(event.clipboardData?.files ?? [])].filter(file => /^image\/(?:png|jpeg|webp)$/.test(file.type));
  if (!images.length) return;
  event.preventDefault();
  if (!dialog.open || !byId('scan-files')) openScreenshotScan();
  byId('scan-files').enqueueScreenshots(images);
});
byId('manual-item').addEventListener('click', openManualItem);
byId('scan-button').addEventListener('click', openScreenshotScan);

byId('filters').addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button || state.filter === button.dataset.filter) return;
  state.filter = button.dataset.filter;
  renderControls();
  renderCards();
  byId('filters').querySelector('[aria-pressed="true"]').focus();
});
byId('class-filters').addEventListener('click', event => {
  const button = event.target.closest('[data-class]');
  if (!button || state.class === button.dataset.class) return;
  state.class = button.dataset.class;
  renderControls();
  renderCards();
  byId('class-filters').querySelector('[aria-pressed="true"]').focus();
});
byId('search').addEventListener('input', event => {
  state.search = event.target.value;
  renderCards();
});
byId('sort').addEventListener('change', event => {
  state.sort = event.target.value;
  renderCards();
});
const gridSize = byId('grid-size');
const gridModes = ['compact', 'standard', 'large'];
let currentGridSize = 'standard';
try {
  const saved = localStorage.getItem('homebase-grid-size');
  if (gridModes.includes(saved)) currentGridSize = saved;
} catch { /* The default remains usable. */ }
function nextGridSize() {
  return gridModes[(gridModes.indexOf(currentGridSize) + 1) % gridModes.length];
}
function renderGridSize() {
  cardList.dataset.size = currentGridSize;
  const label = `${currentGridSize[0].toUpperCase()}${currentGridSize.slice(1)} grid. Switch to ${nextGridSize()} grid`;
  gridSize.setAttribute('aria-label', label);
  gridSize.title = label;
  const columns = 3 - gridModes.indexOf(currentGridSize);
  const step = 18 / columns;
  const tiles = Array.from({length: columns ** 2}, (_, i) =>
    `<rect x="${3 + (i % columns) * step}" y="${3 + Math.floor(i / columns) * step}" width="${step - 1.5}" height="${step - 1.5}" rx="1"/>`);
  gridSize.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${tiles.join('')}</svg>`;
}
renderGridSize();
gridSize.addEventListener('click', () => {
  currentGridSize = nextGridSize();
  renderGridSize();
  try { localStorage.setItem('homebase-grid-size', currentGridSize); } catch { /* Session-only preference. */ }
});
if (matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) {
  let tilted;
  const resetTilt = () => {
    tilted?.style.removeProperty('--tilt-x');
    tilted?.style.removeProperty('--tilt-y');
    tilted?.style.removeProperty('--parallax-x');
    tilted?.style.removeProperty('--parallax-y');
    tilted?.style.removeProperty('--light-intensity');
    tilted = null;
  };
  const moveTilt = event => {
    const card = event.target.closest('.card');
    if (card !== tilted) resetTilt();
    if (!card || event.pointerType !== 'mouse') return;
    tilted = card;
    const bounds = card.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
    const tiltX = (0.5 - y) * 13;
    const tiltY = (x - 0.5) * 13;
    card.style.setProperty('--tilt-x', `${tiltX}deg`);
    card.style.setProperty('--tilt-y', `${tiltY}deg`);
    card.style.setProperty('--parallax-x', `${((0.5 - x) * 6).toFixed(2)}px`);
    card.style.setProperty('--parallax-y', `${((0.5 - y) * 6).toFixed(2)}px`);
    // Measure how far the card faces toward a fixed upper-left light.
    const lightIntensity = 0.5 + (tiltX - tiltY) * 0.034;
    card.style.setProperty('--light-intensity', lightIntensity.toFixed(3));
  };
  for (const surface of [cardList, dialogContent]) {
    surface.addEventListener('pointermove', moveTilt);
    surface.addEventListener('pointerleave', resetTilt);
  }
}
byId('rarity-filter').addEventListener('change', event => {
  state.rarity = event.target.value;
  renderCards();
});
byId('load-more').addEventListener('click', () => {
  const firstNewCard = shownItems;
  appendCards();
  cardList.children[firstNewCard]?.querySelector('.card')?.focus();
});
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    if (!more.hidden && entries.some(entry => entry.isIntersecting)) appendCards();
  }, { rootMargin: '0px 0px 260px 0px' });
  observer.observe(more);
}
byId('cards').addEventListener('click', event => {
  const button = event.target.closest('[data-key]');
  if (button) openDetails(button.dataset.key);
});
byId('cards').addEventListener('error', event => {
  if (event.target.tagName !== 'IMG') return;
  event.target.hidden = true;
  if (event.target.matches('.card-art > img')) event.target.previousElementSibling.hidden = false;
}, true);
dialog.addEventListener('error', event => {
  if (event.target.tagName !== 'IMG') return;
  event.target.hidden = true;
  if (event.target.matches('.card-art > img')) event.target.previousElementSibling.hidden = false;
}, true);
byId('collection-settings').addEventListener('click', openProfile);
window.addEventListener('storage', event => {
  if (event.key !== storageKey) return;
  const next = readCollections();
  if (next.activeId !== collections.activeId && dialog.open) dialog.close();
  collections = next;
  personalProfile = activeProfile(next);
  render();
});
byId('close-dialog').addEventListener('click', () => dialog.close());
byId('help-button').addEventListener('click', showScreenshotHelp);
render();
showFirstVisitHelp();

