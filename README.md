# Floris' Guitars & Gear

A personal instrument and gear archive centered on left-handed guitars, with stories, confirmed specifications, amps, pedalboard plans, accessories, a practice songbook and a maintenance notebook with optional private sync.

Guitars are more than wood and strings. This project preserves why each instrument matters, what is known about it, and which details still need to be researched.

## Public Site

- [guitars.mrfloris.com](https://guitars.mrfloris.com/)
- [GitHub Pages project URL](https://mrfloris.github.io/guitars/)

## Browse The Archive

- [Guitar collection](https://guitars.mrfloris.com/guitars/)
- [Gibson Custom Shop '64 ES-335](https://guitars.mrfloris.com/guitars/gibson-es335/)
- [Gibson Custom SJ-200 Western Classic](https://guitars.mrfloris.com/guitars/gibson-sj200/)
- [Gibson Custom 1960 Les Paul Standard Reissue](https://guitars.mrfloris.com/guitars/gibson-les-paul-1960/)
- [Compare instruments](https://guitars.mrfloris.com/guitars/#compare-instruments)
- [Collection timeline](https://guitars.mrfloris.com/guitars/#timeline)
- [Gear overview](https://guitars.mrfloris.com/gear/)
- [Amps](https://guitars.mrfloris.com/gear/amps/)
- [Pedalboard project](https://guitars.mrfloris.com/gear/pedalboards/)
- [Accessories and storage](https://guitars.mrfloris.com/gear/accessories/)
- [Wishlist and research](https://guitars.mrfloris.com/wishlist/)
- [Songs and tabs](https://guitars.mrfloris.com/music/songs/)
- [My notebook](https://guitars.mrfloris.com/notebook/)
- [Journal](https://guitars.mrfloris.com/blog/)

## Playing and maintaining a guitar

Pick **Practice now** on the homepage. Search by song or artist and open **Practice** to set a guitar, tuning, capo and status. Star favourites and log sessions to bring them back under **Recent**. External lessons and chord charts open at the source.

Each instrument profile links to comparisons, its songs and a maintenance log. In **My notebook** you can save string gauges and tuning, record completed work, set dated tasks and review practice sessions.

These details stay in your browser by default. Anyone using that profile can read them. Before pairing or clearing site data, use **My notebook → Backups** on each device. Keep the plain-text JSON files private.

Optional encrypted sync is available between two trusted browsers. Automatic sync uses an HTTPS relay that can see traffic metadata. File mode works without a relay. Restoring or clearing a notebook disconnects that browser and leaves the other copy alone.

## Repository Layout

```text
starlight-pages/
  src/content/docs/   Canonical public pages
  src/data/           Public instrument, gear and song records
  src/components/     Archive, songbook and notebook views
  src/lib/            Browser interactions and local storage
  src/styles/         Site theme and interaction styles
  public/             CNAME and static public files
resources/            Ignored private research, todos, email notes, and archives
PUBLICATION_POLICY.md Rules for moving information into the public site
.github/workflows/    GitHub Pages deployment
```

See the [authoring guide](starlight-pages/AUTHORING.md) to add a guitar, song, gear entry or reviewed photo. Preview changes with `npm run add -- --help` and the `--dry-run` option from `starlight-pages/`.

## Local Development

Use Node.js 22.12 or newer, then run these commands from `starlight-pages/`:

```sh
npm ci
npm test
npm run build
npm run preview
```

The build validates the public records, navigation and browser code, warns about possible sensitive data, and verifies links, section IDs and assets in the rendered site. Use `npm run dev` for live editing. The development server uses [http://localhost:4321/](http://localhost:4321/) by default. Production output is written to the ignored `starlight-pages/dist/` directory.

## Publishing

Pull requests run a read-only test and build workflow. Its weekly and manual runs also check external reference headers and report warnings. Pushing `main` triggers the GitHub Pages workflow in `.github/workflows/deploy.yml`. Astro builds the Starlight project, GitHub Pages publishes it, and `starlight-pages/public/CNAME` keeps the custom domain attached.

## Privacy Boundary

The `resources/` directory is intentionally ignored in its entirety. It contains private source material such as receipts, correspondence, serial numbers, contact details, insurance notes, archived dealer material, raw research, and todos.

Only curated summaries belong in the public Starlight pages. Exact rules are documented in [PUBLICATION_POLICY.md](PUBLICATION_POLICY.md).

Public photos belong under `starlight-pages/src/assets/` only after serial numbers, labels, addresses, reflections, location clues, and reuse rights have been checked. Raw and private images remain under `resources/`.

## Contributing And Feedback

Corrections and guitar conversation are welcome through GitHub issues or pull requests, especially from other left-handed players.
