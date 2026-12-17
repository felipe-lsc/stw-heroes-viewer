const sharp = require('sharp');
const { createWorker, PSM } = require('tesseract.js');
const englishOcr = require('@tesseract.js-data/eng');
require('./catalog.js');
const { matchPortrait, scanName } = require('./collection-scan.js');
const portraits = Object.entries(require('./scan-portraits.json')).map(([key, fingerprint]) => ({
  key,
  fingerprint
}));

const width = 1920;
const referenceHeight = 1200;
const referenceSize = 24;
const maxBytes = 16 * 1024 * 1024;
const heroes = CATALOG.heroes.map(hero => ({ ...hero, key: 'heroes/' + hero.id }));
const normalize = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
let references;
let workerPromise;
let scanning = false;

const patterns = require('./scan-patterns.json');
// Packed monochrome silhouettes from inventory cards at 1920 x 1200.
function unpack(patterns) {
  return Object.entries(patterns).map(([name, data]) => ({
    name,
    mask: [...Buffer.from(data, 'base64')].flatMap((byte) =>
      Array.from({ length: 8 }, (_, bit) => (byte >> (7 - bit)) & 1)
    )
  }));
}
const icons = unpack(patterns.icons);
const digits = unpack(patterns.digits);

function classify(image, x, y, w, h, templates, pixel) {
  const scores = templates.map(() => 0);
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      let count = 0;
      const overlap = templates.map(() => 0);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const k = ((y + j + dy) * width + x + i + dx) * 3;
          if (!pixel(image[k], image[k + 1], image[k + 2])) continue;
          count++;
          templates.forEach(({ mask }, t) => (overlap[t] += mask[j * w + i]));
        }
      templates.forEach(({ mask }, t) => {
        scores[t] = Math.max(scores[t], (2 * overlap[t]) / (count + mask.reduce((a, b) => a + b, 0)));
      });
    }
  return templates.map(({ name }, i) => ({ name, score: scores[i] })).sort((a, b) => b.score - a.score);
}

function heroTraits(image, { x, y, wide }) {
  let r = 0,
    g = 0,
    b = 0;
  for (let j = 6; j < 46; j++) {
    const k = ((y + j) * width + x + (wide ? 126 : 86)) * 3;
    r += image[k] / 40;
    g += image[k + 1] / 40;
    b += image[k + 2] / 40;
  }
  const rarity =
    r > 190 && g > 177 && g > b + 40 && r - g < 65
      ? 'Mythic'
      : r > 200 && r > g + 65 && g > b + 45
        ? 'Legendary'
        : b > 175 && b > g + 65 && r > 120
          ? 'Epic'
          : b > 175 && b > r + 85 && g > 90
            ? 'Rare'
            : g > 150 && g > r + 40 && g > b + 50
              ? 'Uncommon'
              : null;
  const [first, second] = classify(
    image,
    x + 4,
    y + (wide ? 149 : 84),
    24,
    24,
    icons,
    (r, g, b) => Math.min(r, g, b) > 166
  );
  const icon = first.score > 0.76 && first.score - second.score > 0.08 ? first.name : null;
  return { rarity, type: icon };
}

function readDigits(image, { x, y }, rarity, oneStar, rescaled) {
  const ink = rarity === 'Legendary'
      ? (r, g, b) => g < 106 && r - g > 39 && b < 91
      : rarity === 'Mythic'
        ? (r, g, b) => g < 119 && b < 88 && r - b > 48
        : (r, g, b) => g < 82 && r < 115;
  let text = '';
  for (let i = 0; i < 3; i++) {
    const [first, second] = classify(
      image,
      x + 8 + 12 * i,
      y + 11,
      12,
      16,
      digits,
      ink
    );
    // Only ratings 100–144 have a third digit.
    if (i === 1 && first.score < 0.23) break;
    if (first.score < (rescaled ? 0.73 : 0.84) || first.score - second.score < (rescaled ? 0.07 : 0.045)) return null;
    text += first.name;
    if (i === 1 && (oneStar || Number(text) > 14)) break;
  }
  return readPower(text);
}

function readStars(image, box, gridBottom) {
  const y = box.y + (box.wide ? 197 : 132);
  if (y >= gridBottom) return {};
  const marks = Array.from({ length: 5 }, (_, i) => {
    let blue = 0, white = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) {
      const offset = ((y + dy) * width + box.x + 11 + i * 12 + dx) * 3;
      const r = image[offset], g = image[offset + 1], b = image[offset + 2];
      if (r < 110 && g > 155 && b > 180) blue++;
      if (Math.min(r, g, b) > 195) white++;
    }
    if (blue >= 3) return 'blue';
    if (white >= 3) return 'white';
    return 'empty';
  });
  const tier = marks.filter(mark => mark !== 'empty').length;
  if (!tier || marks.slice(0, tier).includes('empty')) return {};
  const superchargers = marks.filter(mark => mark === 'blue').length;
  return superchargers && tier !== 5 ? { tier } : { tier, superchargers };
}

// Rows scroll continuously. Find the shared top edge after the gap
// between rows, ignoring the yellow outline of the selected slot.
function locateCards(image, gridBottom, rescaled) {
  const layouts = [
    { columns: [37, 144, 251, 358, 465, 572, 679, 786], pitch: 150, rim: 86, wide: false },
    { columns: [35, 178, 321, 463, 606, 749], pitch: 215, rim: 126, wide: true }
  ];
  const grids = layouts.map((layout) => locateGrid(image, layout, gridBottom, rescaled));
  return grids.sort((a, b) => b.strength - a.strength)[0].boxes;
}

function locateGrid(image, { columns, pitch, rim, wide }, gridBottom, rescaled) {
  const boxes = [];
  function brightness(x, y) {
    const k = (y * width + x) * 3;
    return image[k] + image[k + 1] + image[k + 2];
  }
  function edge(x, y) {
    let contrast = 0;
    for (let i = 4; i < 84; i += 4) contrast += brightness(x + i, y) - brightness(x + i, y - 1);
    return contrast / 20;
  }
  const votes = Array(pitch).fill(0);
  const rows = new Map();
  const lastTop = gridBottom - (wide ? 172 : 100);
  for (let y = 421; y <= lastTop; y++) {
    let score = 0;
    for (const x of columns) {
      const border = x + rim - (rescaled ? 3 : 0);
      if (brightness(border, y - 2) < 280 && brightness(border, y + 2) > 300)
        score += Math.max(0, edge(x, y) - 85);
    }
    rows.set(y, score);
    votes[y % pitch] += score;
  }
  const strength = Math.max(...votes);
  if (!strength) return { strength, boxes };
  const phase = votes.indexOf(Math.max(...votes));
  for (let expected = 421 + ((phase + pitch - (421 % pitch)) % pitch); expected <= lastTop; expected += pitch) {
    let top = expected;
    if (rescaled) {
      for (let nearby = expected - 8; nearby <= expected + 8; nearby++) {
        if ((rows.get(nearby) ?? 0) > (rows.get(top) ?? 0)) top = nearby;
      }
    }
    const positions = rescaled ? columns.map(x => {
      let best = x, strongest = 0;
      for (let dx = -5; dx <= 5; dx++) {
        let score = 0;
        for (let j = 5; j < 80; j += 3)
          score += Math.max(0, brightness(x + dx, top + j) - brightness(x + dx - 2, top + j) - 100);
        if (score > strongest) { strongest = score; best = x + dx; }
      }
      return best;
    }) : columns;
    const slots = positions.filter((x) => {
      const border = x + rim - (rescaled ? 3 : 0);
      let count = 0;
      for (let j = 4; j < 82; j += 3) if (brightness(border, top + j) > 285) count++;
      const topEdge = brightness(border, top + 1) > 290 || isHighlighted(image, { x, y: top });
      return (count > (rescaled ? 16 : 21) && topEdge) ||
        (rescaled && count >= 10 && edge(x, top) >= 160);
    });

    for (const x of slots) boxes.push({ x, y: top, wide });
  }
  return { strength, boxes };
}

function getReferences() {
  if (!references) {
    const data = require('./scan-reference.json');
    references = heroes
      .filter((item) => data[item.key])
      .map((item) => {
        const pixels = Buffer.from(data[item.key], 'base64');
        const points = [];
        for (let y = 2; y < 22; y += 1) {
          for (let x = 2; x < 22; x += 2) {
            const i = (y * referenceSize + x) * 4;
            if (pixels[i + 3] < 235) continue;
            points.push([y * referenceSize + x, pixels[i], pixels[i + 1], pixels[i + 2]]);
          }
        }
        return { ...item, points };
      });
  }
  return references;
}

// Sample only the interior artwork. The PL badge, favorite marker,
// class icon and upgrade stars must not become part of the identity.
function fingerprint(image, box) {
  const bytes = [];
  // The six-column view shows more of the torso. Scale around the
  // portrait center and keep the portion visible in both layouts.
  for (let j = 0; j < 12; j++)
    for (let i = 0; i < 12; i++) {
      const dx = 11 + i * 6;
      const dy = 12 + j * 6;
      if ((dx < 53 && dy < 36) || (dx > 60 && dy < 30)) continue;
      const x = box.x + (box.wide ? 64 + Math.round((dx - 44) * 1.46) : dx);
      const y = box.y + (box.wide ? Math.round(dy * 1.46) : dy);
      const k = (y * width + x) * 3;
      bytes.push(image[k], image[k + 1], image[k + 2]);
    }
  return Buffer.from(bytes).toString('base64');
}

function sampleGrid(image, box, left, top, size) {
  const pixels = [];
  for (let y = 0; y < referenceSize; y++) {
    for (let x = 0; x < referenceSize; x++) {
      const px = Math.round(left + ((x + 0.5) * size) / referenceSize);
      const py = Math.round(top + ((y + 0.5) * size) / referenceSize);
      const inside =
        px >= box.x + 3 &&
        px < box.x + (box.wide ? 124 : 84) &&
        py >= box.y + 6 &&
        py < box.y + (box.wide ? 148 : 86);
      const badge =
        (px < box.x + 43 && py < box.y + 29) || (px > box.x + (box.wide ? 105 : 65) && py < box.y + 21);
      const i = (py * width + px) * 3;
      pixels.push(inside && !badge ? i : -1);
    }
  }
  return pixels;
}

function matchArt(image, box, candidates) {
  function search(sizes, offsets, heights) {
    const samples = [];
    for (const size of sizes) {
      for (const dx of offsets) {
        for (const dy of heights) {
          const scale = box.wide ? 1.46 : 1;
          samples.push(
            sampleGrid(
              image,
              box,
              box.x + ((box.wide ? 127 : 87) - size * scale) / 2 + dx,
              box.y + dy * scale,
              size * scale
            )
          );
        }
      }
    }
    return candidates.map((candidate) => {
      let best = Infinity;
      for (const sample of samples) {
        let sum = 0;
        let count = 0;
        for (let j = 0; j < candidate.points.length; j++) {
          const point = candidate.points[j];
          const i = sample[point[0]];
          if (i < 0) continue;
          const r = image[i],
            g = image[i + 1],
            b = image[i + 2];
          const red = point[1],
            green = point[2],
            blue = point[3];
          const brightness = (r - red + g - green + b - blue) / 3;
          sum += Math.min(
            115,
            Math.abs(brightness) * 0.65 +
              Math.abs(r - g - red + green) * 0.48 +
              Math.abs(g - b - green + blue) * 0.48
          );
          count++;
        }
        if (count < Math.max(22, candidate.points.length * 0.18)) continue;
        best = Math.min(best, sum / count + 110 / count);
      }
      return { key: candidate.key, distance: best };
    });
  }
  const ranked = search([112, 116, 120], [-1, 0, 1], [2, 4, 6]);
  // Some hero portraits use a much tighter crop. Keep the strongest
  // alignment per identity so two zoom levels never compete as runners-up.
  if (ranked.length && Math.min(...ranked.map((m) => m.distance)) > 24) {
    for (const more of [
      search([104, 110, 126, 134], [-4, 0, 4], [-6, 0, 5, 9]),
      search([154, 162, 170, 178, 186], [-4, 0, 4], [-24, -18, -12, -6])
    ]) {
      more.forEach((m, i) => (ranked[i].distance = Math.min(ranked[i].distance, m.distance)));
    }
  }
  return ranked.sort((a, b) => a.distance - b.distance).filter((m) => Number.isFinite(m.distance));
}

// Use only the original independent matches as boundaries. Guesses cannot
// propagate to other unknown cards, and equal names allow duplicate copies.
function refineByName(rows, rankings, candidates) {
  const names = new Map(candidates.map((item) => [item.key, scanName(item.name)]));
  const anchors = rows.flatMap((row, i) => (row.confident && names.get(row.matches[0]) ? [i] : []));
  for (let a = 1; a < anchors.length; a++) {
    const left = anchors[a - 1],
      right = anchors[a];
    if (right === left + 1) continue;
    const low = names.get(rows[left].matches[0]);
    const high = names.get(rows[right].matches[0]);
    if (!low || !high || low > high) continue;
    for (let i = left + 1; i < right; i++) {
      const row = rows[i];
      if (row.confirmedTitle || row.confident) continue;
      const ranked = rankings[i];
      const within = ranked.filter((m) => !names.get(m.key) || (names.get(m.key) >= low && names.get(m.key) <= high));
      const [best, second] = within;
      if (!best) continue;
      row.matches = [...new Set(within.map((m) => m.key))].slice(0, 4);
      row.nameBounds = [rows[left].matches[0], rows[right].matches[0]];
      // Order alone never establishes an identity. Require supporting art,
      // reliable PL and a clear separation from other plausible portraits.
      const gap = (second?.distance ?? Infinity) - best.distance;
      if (
        row.reliablePower &&
        row.power &&
        best.distance < 43 &&
        gap >= 7 &&
        best.distance <= ranked[0].distance + 4 &&
        row.traits.rarity &&
        (row.traits.type || best.distance < 32)
      ) {
        row.confident = true;
        row.thumbnail = null;
      }
    }
  }
}

function crop(box, dx, dy, w, h) {
  return { left: box.x + dx, top: box.y + dy, width: w, height: h };
}

async function powerImage(image, area, selected = false) {
  const raw = await image.clone().extract(area).removeAlpha().raw().toBuffer();
  const digits = Buffer.alloc(area.width * area.height);
  for (let i = 0; i < digits.length; i++) {
    const [r, g, b] = raw.subarray(i * 3, i * 3 + 3);
    const dark = g < 105 && (r < 155 || r - g > 38) && b < 140;
    digits[i] = (selected ? r > 219 && g > 219 && b > 219 : dark) ? 0 : 255;
  }
  return sharp(digits, { raw: { width: area.width, height: area.height, channels: 1 } })
    .resize(area.width * 4, area.height * 4)
    .extend({ top: 16, bottom: 16, left: 16, right: 16, background: '#fff' })
    .png()
    .toBuffer();
}

function readPower(text) {
  const value = Number(text.trim());
  return /^\d{1,3}$/.test(text.trim()) && value >= 1 && value <= 144 ? value : null;
}

function textDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (const [i, left] of [...a].entries()) {
    const next = [i + 1];
    for (const [j, right] of [...b].entries()) {
      next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(left !== right)));
    }
    row = next;
  }
  return row.at(-1);
}

function brightHeadingWidth(image) {
  const columns = [];
  for (let x = 74; x < 368; x++) {
    let white = 0;
    for (let y = 124; y < 173; y++) {
      const i = (y * width + x) * 3;
      if (image[i] > 222 && image[i + 1] > 222 && image[i + 2] > 222) white++;
    }
    if (white > 5) columns.push(x);
  }
  return columns.length > 50 ? columns.at(-1) - columns[0] : 0;
}

function isHighlighted(image, box) {
  for (let x = box.x - 6; x <= box.x + 2; x++) {
    let count = 0;
    for (let y = box.y; y < box.y + 110; y++) {
      const i = (y * width + x) * 3;
      if (image[i] > 230 && image[i + 1] > 220 && image[i + 2] < 70) count++;
    }
    if (count > 70) return true;
  }
  return false;
}

// Tall windows can use a larger UI scale than the screenshot width suggests.
// The upper edge of the details panel provides a second scale reference.
function uiScale(pixels, imageWidth, imageHeight) {
  const widthScale = imageWidth / width;
  if (imageWidth / imageHeight >= 1.4) return widthScale;
  let best;
  for (let y = Math.floor(imageWidth * .085); y < imageWidth * .14; y++) {
    let start = -1;
    for (let x = Math.floor(imageWidth * .45); x < imageWidth; x++) {
      const i = (y * imageWidth + x) * 3;
      const above = i - imageWidth * 6;
      const change = pixels[i] + pixels[i + 1] + pixels[i + 2] -
        pixels[above] - pixels[above + 1] - pixels[above + 2];
      if (change > 65) {
        if (start < 0) start = x;
        continue;
      }
      if (start >= 0 && start <= imageWidth * .66 && x - start > imageWidth * .24 &&
          Math.abs(y - start * (189 / 920)) < 4 && (!best || x - start > best.length)) {
        best = { x: start, length: x - start };
      }
      start = -1;
    }
  }
  return best ? best.x / 920 : widthScale;
}

async function scanScreenshot(input) {
  const { data: pixels, info } = await sharp(input, { limitInputPixels: 30_000_000 }).rotate()
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width < 800 || info.height < 450)
    throw new Error('Use a full game screenshot at least 800 × 450 pixels.');
  const scale = uiScale(pixels, info.width, info.height);
  const rescaled = Math.abs(scale - 1) > .005;
  const normalizedWidth = Math.min(width, Math.round(info.width / scale));
  const height = Math.round(info.height / scale);
  if (height < 700 || height > 3000)
    throw new Error('Use a full Heroes screenshot with the grid and details panel visible.');
  // The bottom toolbar and margin use the same UI scale as the grid.
  const gridBottom = height - (referenceHeight - 1040);
  const imagePixels = await sharp(pixels, { raw: info })
    .resize(normalizedWidth, height, { fit: 'fill' })
    .extend({ right: width - normalizedWidth, background: '#000' })
    .raw().toBuffer();
  const frame = sharp(imagePixels, { raw: { width, height, channels: 3 } });
  workerPromise ??= createWorker('eng', 1, { langPath: englishOcr.langPath }).catch((error) => {
    workerPromise = null;
    throw error;
  });
  const worker = await workerPromise;
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_WORD,
    tessedit_char_whitelist: '',
    user_defined_dpi: '300'
  });
  const heading = frame.clone().extract({ left: 75, top: 121, width: 180, height: 55 })
    .resize({ width: 540 }).greyscale().threshold(200).negate();
  const headingText = normalize((await worker.recognize(await heading.png().toBuffer())).data.text);
  if (!['heroes', 'herois'].includes(headingText) || brightHeadingWidth(imagePixels) > 190) {
    throw new Error('The inventory screen was not recognized. Use a full Heroes screenshot.');
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  const sortLabel = await frame.clone().extract({ left: 54, top: 222, width: 310, height: 40 })
    .resize({ width: 930 }).greyscale().threshold(120).negate().png().toBuffer();
  const sortText = normalize((await worker.recognize(sortLabel)).data.text);
  const candidates = getReferences();
  const sortedByName = headingText === 'heroes' && sortText === 'sortedbyname';
  const rankings = [];
  const title = frame
    .clone()
    .extract({ left: 938, top: 240, width: 480, height: 34 })
    .resize({ width: 1440 })
    .greyscale()
    .threshold(205).negate();
  const selectedName = normalize((await worker.recognize(await title.png().toBuffer())).data.text);
  const titleMatches = candidates
    .map((item) => ({ item, name: scanName(item.name) }))
    .filter(({name}) => name)
    .map(({item, name}) => ({ item, distance: textDistance(selectedName, name) }))
    .sort((a, b) => a.distance - b.distance);
  const selected =
    selectedName.length > 5 && titleMatches[0]?.distance <= 2 && (titleMatches[1]?.distance ?? Infinity) > titleMatches[0].distance
      ? titleMatches[0].item
      : null;

  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_WORD, tessedit_char_whitelist: '0123456789' });
  const boxes = locateCards(imagePixels, gridBottom, rescaled);
  const rows = [];
  const blurred = await frame.clone().blur(1.7).raw().toBuffer();
  const highlighted = boxes.filter((box) => isHighlighted(imagePixels, box));
  for (const box of boxes) {
    const traits = heroTraits(imagePixels, box);
    const stars = readStars(imagePixels, box, gridBottom);
    const oneStar = stars.tier === 1;
    const digitPower = readDigits(imagePixels, box, traits.rarity, oneStar, rescaled);
    const rating = digitPower ? null : await worker.recognize(await powerImage(frame,
      crop(box, 4, 3, oneStar && rescaled ? 31 : 43, 26)));
    let power = digitPower ?? readPower(rating.data.text);
    if (oneStar && power > 26) power = null;
    const eligible = candidates.filter(
      (c) =>
        (!traits.type || c.type === traits.type) &&
        (!traits.rarity || c.rarities.includes(traits.rarity))
    );
    const confirmedTitle =
      selected && eligible.includes(selected) && highlighted.length === 1 && highlighted[0] === box;
    if (confirmedTitle && !digitPower) {
      power =
        readPower(
          (await worker.recognize(await powerImage(frame, { left: 960, top: 321, width: 66, height: 36 }, true)))
            .data.text
        ) ?? power;
    }
    const signature = fingerprint(blurred, box);
    const alternate = matchPortrait(portraits, signature, (key) => eligible.some((item) => item.key === key));
    const matches = matchArt(blurred, box, eligible);
    if (alternate) matches.unshift({ key: alternate, distance: 0 });
    if (confirmedTitle) matches.unshift({ key: selected.key, distance: 0 });
    if (sortedByName) rankings.push(matches);
    const [best, second] = matches;
    const gap = (second?.distance ?? 100) - (best?.distance ?? Infinity);
    const clearArt =
      best &&
      ((best.distance < 25 && gap >= 4) ||
        (best.distance < 35 && gap >= 9) ||
        (traits.type && traits.rarity && best.distance < 41 && gap >= 16));
    // At low resolution an artwork edge can look like a third digit, especially
    // when the bottom of the card is clipped and its stars are unavailable.
    const ambiguousPower = rescaled && !digitPower && !stars.tier && power >= 120 && power < 130;
    if (ambiguousPower && !confirmedTitle) power = null;
    const reliablePower = digitPower !== null || (rating?.data.confidence >= 80 && power >= 10);
    const confident = Boolean(power && reliablePower && (confirmedTitle || alternate || clearArt));
    const thumbnail = confident
      ? null
      : await frame
          .clone()
          .extract(crop(box, 0, 0, box.wide ? 128 : 87, Math.min(box.wide ? 207 : 142, gridBottom - box.y)))
          .webp()
          .toBuffer();
    rows.push({
      ...stars,
      fingerprint: signature,
      reliablePower,
      confirmedTitle: Boolean(confirmedTitle),
      traits,
      power,
      matches: [...new Set(matches.map((item) => item.key))].slice(0, 4),
      confident,
      thumbnail: thumbnail && `data:image/webp;base64,${thumbnail.toString('base64')}`
    });
  }
  if (sortedByName) refineByName(rows, rankings, candidates);
  return { rows, sortedByName };
}

async function handleScan(request, response, url) {
  if (url.pathname !== '/api/scan-screenshot') return false;
  const send = (status, data) =>
    response
      .writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      .end(JSON.stringify(data));
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    send(405, { error: 'Use POST to scan a screenshot.' });
    return true;
  }
  if (!/^image\/(?:png|jpeg|webp)$/i.test(request.headers['content-type'] ?? '')) {
    send(415, { error: 'Choose a PNG, JPEG, or WebP screenshot.' });
    return true;
  }
  if (scanning) {
    send(429, { error: 'Another screenshot is being scanned. Try again shortly.' });
    return true;
  }
  scanning = true;
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        request.resume();
        send(413, { error: 'Choose a screenshot under 16 MB.' });
        return true;
      }
      chunks.push(chunk);
    }
    send(200, await scanScreenshot(Buffer.concat(chunks)));
  } catch (error) {
    send(422, {
      error:
        error.message.startsWith('Use a full') || error.message.startsWith('The inventory screen')
          ? error.message
          : 'This screenshot could not be read. Use a full Heroes screenshot.'
    });
  } finally {
    scanning = false;
  }
  return true;
}

module.exports = { handleScan, scanScreenshot };

