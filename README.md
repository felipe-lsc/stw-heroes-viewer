# STW Heroes Viewer

A browser-based hero collection tracker for Fortnite Save the World. The catalog contains 243 heroes using [PennyDB](https://pennydb.net/stw-db) and game update notes.

## Run locally

Run `npm start` with Node.js 24 or newer, then open [STW Heroes Viewer](http://127.0.0.1:3000). The catalog and local tracker also work on a static host. Screenshot scanning and live hero details require the Node server.

## Track a collection

The site opens in Catalog only mode. Choose **Add or edit hero** to search the catalog and save its inventory progress. Saving your first hero creates a local collection. Open **Collections** to create, switch, delete, import, or export collections.

## Scan screenshots

Set the game language to English, sort heroes by name, and uncheck **Prioritize Favorites**. Open the full Heroes inventory screen with the grid and the selected hero panel visible. Copy a screenshot and paste it into STW Heroes Viewer with Ctrl+V, or use **Scan screenshots** to select several images. The scanner follows six- and eight-column grids as you scroll, including widescreen and tall game windows. It checks rarity colors and class icons, compares portrait crops at multiple zoom levels, and reads power ratings. When the English Sorted by Name label is visible, the scanner uses confidently identified heroes on both sides to narrow uncertain matches. Duplicate names are allowed. Keep the top of each portrait and the class icon visible. Overlap screenshots by a row to catch clipped portraits. It processes screenshots on the local server.

Saving reviewed heroes also remembers their artwork in this browser across collections. Only small color fingerprints and catalog IDs are saved for recognition. Skipped portraits are ignored. Use **Forget learned matches** in the scanner to clear these examples without changing inventory.

The scanner saves confident matches and leaves ambiguous portraits for review. It records that you have at least one copy and keeps the highest saved PL. Repeated screenshots and lower-PL copies leave existing entries alone. Ownership is recorded once per hero. Use manual editing to enter progress you cannot capture in a screenshot.

Each hero is counted once across rarities. Your profile is stored in this browser, and **Export JSON** creates a portable backup.

The grid loads more heroes as you scroll. Filter by class or rarity. Each hero uses the selected rarity color or its highest catalog rarity. Counts include all rarities for that hero.

Open a hero to inspect perks, abilities, team perks, and any documented Collection Book location. The inspector fetches live data from [PennyDB](https://pennydb.net/stw-db), with supplementary dates and game icons from the [Fortnite Wiki](https://fortnite.fandom.com/wiki/Heroes). Some entries have no documented release date or perk icon. Heroes with unknown dates stay at the end of both release date sorts.

Under **Edit my collection**, record the item's evolution stars, in-game power rating and number of Superchargers used. The app displays your recorded power on hero portraits.

## Import format

Import expects the format below. Each hero’s details show its catalog ID. Progress fields are optional and older backups still load. The inventory fields are `tier`, `power` and `superchargers`.

```json
{
  "version": 1,
  "name": "My Heroes",
  "items": {
    "heroes/rescue-trooper-ramirez": { "copies": 2, "tier": 5, "power": 144, "superchargers": 5 },
    "heroes/buckshot-raptor": { "copies": 1 }
  }
}
```

Each import creates a new local collection and selects it. Thumbnails beyond the included heroes load from PennyDB.


## Deploy on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/felipe-lsc/stw-heroes-viewer)

The blueprint creates one free Node.js web service. Collections remain in browser storage.
