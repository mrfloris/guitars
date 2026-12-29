# Starlight Public Site

This directory contains the canonical public site for [guitars.mrfloris.com](https://guitars.mrfloris.com/). It uses [Astro](https://astro.build/) with [Starlight](https://starlight.astro.build/).

Use Node.js 22.12 or newer.

## Commands

Run these commands from this directory. The [authoring guide](AUTHORING.md) covers adding public entries and approved photos.

| Command | Action |
| --- | --- |
| `npm ci` | Install the locked dependencies |
| `npm run add -- --help` | Show the guitar, gear and song entry commands |
| `npm test` | Test authoring, validation, comparison, local storage, backups, encryption and sync |
| `npm run check:docs` | Check public content, JSON data, routes, navigation, titles, README links and the custom domain. Review any privacy warnings |
| `npm run check:types` | Type-check the TypeScript modules in `src/lib/` |
| `npm run check:links` | Check internal links, fragments and assets in the latest build |
| `npm run check:external` | Run advisory HEAD checks for reviewed public links in that build |
| `npm run dev` | Start the local site at `http://localhost:4321/` |
| `npm run build` | Run source checks, type-check the browser code, build into the ignored `dist/` directory and verify internal links |
| `npm run preview` | Preview the production build locally |
| `npm run astro -- --help` | Show Astro CLI help |

## Content Structure

```text
src/content/docs/
  about/       Archive and publication approach
  blog/        Journal index and future posts
  gear/        Amps, pedalboards, accessories, and storage
  guitars/     Collection overview and individual guitar pages
  music/       Songs, tabs, and practice notes
  notebook.mdx Log, tasks, practice history and backups
  index.mdx    Homepage
  wishlist.md  Public research and future ideas
```

`astro.config.mjs` owns the navigation, site metadata, and custom domain. `src/styles/custom.css` contains the restrained visual theme and interactive card states.

## Personal records

The site has no account server. Song preferences, practice sessions, setup details and maintenance entries use the versioned `floris-guitars.notebook.v1` localStorage key. Each origin and browser profile has separate storage. Browsers can clear local data. The notebook page is excluded from Pagefind and requests no indexing.

Export a backup from **My notebook → Backups** before clearing site data or changing devices. Keep it outside the repository. Restore checks the version and shape of the JSON, then asks before replacing all local data. Backups and browser storage are unencrypted. Keep serial numbers, correspondence and financial records elsewhere.

Blocked, damaged or full storage triggers a temporary mode limited to the current page. Export unsaved notebook changes before leaving. A failed restore leaves the previous data intact. The optional screen wake control needs a supported browser and HTTPS or localhost.

### Device sync

Device sync is temporarily disabled site-wide. With `__DEVICE_SYNC_ENABLED__` set to `false` in `astro.config.mjs`, the build omits the controls and transfer code. Existing notebooks remain readable and edits stay local. To restore the feature, set the flag to `true`, rebuild and redeploy. Previously linked browsers can then resume exchanging changes.

When enabled, automatic mode requires two trusted browsers open at the same time. It uses end-to-end encryption over an HTTPS relay that can observe connection metadata and transfer sizes. File mode works without network transfers. Keep sync files, browser data, screenshots of device details and personal backups out of version control and public issues.

Offline changes merge by field, log entry and practice session. Simultaneous edits to the same field require a choice. Individual deletions sync. Clearing or restoring local data disconnects that browser. Sync files are specific to the two linked browsers and cannot replace a backup.

## Private Source Material

Never copy the repository's ignored `resources/` directory wholesale into this site. It may contain serial numbers, invoices, exact prices, contact details, correspondence, insurance records, private photos, and unfinished research.

Use the repository-level `PUBLICATION_POLICY.md` before promoting facts or images into a public page.

## Deployment

A push to `main` runs the GitHub Pages workflow from the repository root. `public/CNAME` declares `guitars.mrfloris.com` as the custom domain.
