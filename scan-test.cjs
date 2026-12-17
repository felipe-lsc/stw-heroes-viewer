const fs = require('node:fs');
const assert = require('node:assert/strict');
require('./catalog.js');

// Pass full-size examples in order: top, Mythics, lower PLs, six-column Soldiers, name-sorted Soldiers.
const repeat = (n, power) => Array(n).fill(power);
const expected = [
  [...repeat(9, 144), ...repeat(23, 130)],
  [130, 142, ...repeat(22, 130)],
  [...repeat(19, 130), 129, 124, 117, 106, 102, 102, 94, 94, 91, 90, 77, 77, 73],
  [144, ...repeat(17, 130)],
  [12, 12, 12, 12, 130, 12, 144, 12, 130, 130, 130, 51, 130, 12, ...repeat(6, 130), 12, ...repeat(10, 130), 12]
];
const classes = [
  'SOOOOONO' + 'OOCNONCO' + 'SCSOSNSN' + 'OCNCCSSS',
  'NCOCNCSC' + 'NONSCOSO' + 'SOSCNNSC',
  'SNNSSOSN' + 'NCOCNOSS' + 'ONOCCNCC' + 'CNSSOOOS'
];
async function test(paths) {
  assert.ok(paths.length >= 3, 'Supply three hero screenshots and optionally two more hero screenshots');
  const scans = [];
  for (const [i, path] of paths.entries()) {
    const response = await fetch('http://127.0.0.1:3000/api/scan-screenshot', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: fs.readFileSync(path)
    });
    assert.equal(response.status, 200);
    const { rows, sortedByName } = await response.json();
    assert.equal(sortedByName, i === 4);
    if (i === 4) {
      assert.deepEqual(rows[8].nameBounds, ['heroes/buccaneer-jonesy', 'heroes/buckshot-raptor']);
      assert.equal(rows[8].matches[0], 'heroes/buccaneer-ramirez');
      assert.equal(rows[11].matches[0], 'heroes/bunny-brawler-luna');
      assert.equal(rows[11].confident, true);
      assert.equal(rows[15].matches[0], 'heroes/chromium-ramirez');
      assert.equal(rows[15].confident, false);
      assert.equal(rows[28].confident, false);
      assert.ok(!rows[28].matches.includes('heroes/chaos-agent'));
    } else assert.ok(rows.every((row) => !row.nameBounds));
    scans.push(rows);
    const confident = rows.filter((row) => row.confident);
    console.log('heroes', confident.length, 'automatic of', rows.length);
    assert.deepEqual(
      rows.map((row) => row.power),
      expected[i]
    );
    if (i < 3) {
      assert.equal(rows.map((r) => r.traits.type[0]).join(''), classes[i]);
      rows.forEach((row, j) => {
        const mythic = (i === 0 && j === 9) || (i === 1 && j >= 2 && j <= 22);
        assert.equal(row.traits.rarity, mythic ? 'Mythic' : i === 2 && j === 27 ? 'Epic' : 'Legendary');
      });
    }
    for (const row of rows) {
      if (!row.confident) assert.ok(row.thumbnail.startsWith('data:image/webp'));
      assert.ok(row.matches.length);
      for (const key of row.matches) {
        const [category, id] = key.split('/');
        assert.equal(category, 'heroes');
        const item = CATALOG.heroes.find((item) => item.id === id);
        assert.ok(item.rarities.includes(row.traits.rarity));
        if (row.traits.type) assert.equal(item.type, row.traits.type);
      }
    }
    if (i === 3) {
      assert.ok(rows.every((r) => r.traits.type === 'Soldier'));
      assert.equal(rows[2].matches[0], 'heroes/buckshot-raptor');
      assert.equal(rows[7].matches[0], 'heroes/survivalist-jonesy');
      const { matchPortrait, rememberPortraits, mergeScreenshotRows } = require('./collection-scan.js');
      const key = 'heroes/steel-wool-carlos';
      const fingerprint = rows[16].fingerprint;
      const examples = rememberPortraits(
        [],
        [
          { key, fingerprint },
          { key: '', fingerprint: rows[1].fingerprint }
        ]
      );
      assert.equal(examples.length, 1);
      const lookup = (r) => matchPortrait(examples, r.fingerprint, () => true);
      assert.equal(lookup(rows[16]), key);
      assert.equal(lookup(scans[1][18]), key);
      assert.equal(lookup(rows[17]), null);
      assert.equal(
        matchPortrait(examples, fingerprint, () => false),
        null
      );
      assert.deepEqual(rememberPortraits(examples, [{ key: 'other', fingerprint }]), [
        { key: 'other', fingerprint }
      ]);
      const items = { [key]: { copies: 2, power: 144 } };
      assert.deepEqual(mergeScreenshotRows(items, [{ key: lookup(rows[16]), power: 130 }]).items, items);
    }
    if (i === 0) {
      assert.equal(rows[18].matches[0], 'heroes/buckshot-raptor');
      assert.equal(rows[31].matches[0], 'heroes/survivalist-jonesy');
      assert.equal(rows[0].matches[0], 'heroes/breakbeat-wildcat');
      assert.equal(rows[6].matches[0], 'heroes/paleo-luna');
      assert.equal(rows[21].matches[0], 'heroes/dennis');
    }
    if (i === 1) assert.equal(rows[7].matches[0], 'heroes/dennis-jr');
    assert.ok(confident.length >= [30, 22, 20, 17, 30][i]);
  }
}
test(process.argv.slice(2));
