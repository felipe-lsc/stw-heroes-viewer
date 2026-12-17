'use strict';

function mergeScreenshotRows(items, rows) {
  const next = { ...items };
  let added = 0;
  let upgraded = 0;
  let skipped = 0;
  for (const { key, power, tier, superchargers } of [...rows].sort((a, b) => b.power - a.power)) {
    if (!Number.isInteger(power) || power < 1 || power > 144) continue;
    const previous = next[key] ?? { copies: 0 };
    if (!previous.copies) added++;
    else if (power > (previous.power ?? 0)) upgraded++;
    else if (power !== previous.power ||
      !((tier > (previous.tier ?? 0)) || (superchargers > (previous.superchargers ?? 0)))) {
      skipped++;
      continue;
    } else upgraded++;
    next[key] = {
      ...previous,
      copies: 1,
      ...(tier ? { tier: Math.max(tier, previous.tier ?? 0) } : {}),
      ...(superchargers != null ? { superchargers: Math.max(superchargers, previous.superchargers ?? 0) } : {}),
      power: Math.max(power, previous.power ?? 0)
    };
  }
  return { items: next, added, upgraded, skipped };
}

if (typeof module !== 'undefined') module.exports = { mergeScreenshotRows };

// Fingerprints encode the same 107 RGB samples in both inventory layouts.
function portraitDistance(a, b) {
  if (!a || !b || a.length !== 428 || b.length !== 428) return Infinity;
  const left = atob(a);
  const right = atob(b);
  if (left.length !== 321 || right.length !== 321) return Infinity;
  let sum = 0;
  for (let i = 0; i < left.length; i++) sum += Math.abs(left.charCodeAt(i) - right.charCodeAt(i));
  return sum / left.length;
}

function rememberPortraits(previous, rows) {
  let examples = previous.slice();
  for (const { key, fingerprint } of rows) {
    if (!key || !fingerprint) continue;
    // A later correction replaces the old label for the same art.
    examples = examples.filter((example) => portraitDistance(example.fingerprint, fingerprint) > 9);
    examples.push({ key, fingerprint });
  }
  return examples.slice(-1200);
}

function matchPortrait(examples, fingerprint, eligible) {
  let best = Infinity,
    runner = Infinity,
    key = null;
  for (const example of examples) {
    if (!eligible(example.key)) continue;
    const distance = portraitDistance(example.fingerprint, fingerprint);
    if (distance < best) {
      if (key !== example.key) runner = best;
      key = example.key;
      best = distance;
    } else if (key !== example.key) runner = Math.min(runner, distance);
  }
  return best <= 14 && runner - best >= 4 ? key : null;
}

if (typeof module !== 'undefined')
  Object.assign(module.exports, { matchPortrait, rememberPortraits, portraitDistance });

function scanName(name) {
  return name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
}

if (typeof module !== 'undefined') module.exports.scanName = scanName;
