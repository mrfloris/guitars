# Adding to the archive

Run these commands in `starlight-pages/` after installing the locked dependencies with `npm ci`. See all options with `npm run add -- --help`.

**Every field here becomes public.** Check [the publication policy](../PUBLICATION_POLICY.md) first. Use the browser notebook for personal notes. Keep private records, identifiers, receipts, backups and raw images outside the public source tree. The generator accepts individual text fields and does not import files.

The examples use fictional data. Keep `--dry-run` to preview a record without changing files. Replace the example values and remove `--dry-run` when you are ready to write. Each ID uses lowercase letters, digits and single hyphens. Choose a stable ID because links and browser notes depend on it. The notebook reserves `general` and the `gear-` prefix for its own use, so avoid those for instruments.

## Guitar

```sh
npm run add -- guitar example-jumbo --dry-run \
  --name "Example Jumbo" --type Acoustic --status Owned \
  --handedness "Left-handed" --year 2024 --year-kind "Model year" \
  --summary "The acoustic I reach for when practising at home."
```

This adds a record to [instruments.json](src/data/instruments.json) and creates `src/content/docs/guitars/example-jumbo.md`. The sidebar and collection use that record automatically. Edit the new page to tell the story and document confirmed details.

- Use `Owned`, `Inherited`, `Build project`, `Identification pending` or `On loan` for the status.
- Omit uncertain details. Handedness is optional. Give a confirmed year with either `Build year` or `Model year`. The timeline uses that date. Use `--sidebar-label` for a shorter name.
- To add comparison details, edit the record’s `specs` object. Reuse existing labels such as `Finish` and `Neck`. For an instrument already listed with `"slug": null`, add its page manually and set the existing record’s slug to the filename without `.md`. Leave its ID unchanged.
- For a reviewed personal photo, strip metadata and check the whole frame for identifying details and reflections. Confirm reuse rights. Put the approved image in `src/assets/instruments/`, set `photo` to its filename, and supply descriptive `photoAlt` text. Use letters, numbers, underscores or hyphens with a lowercase `.jpg`, `.jpeg`, `.png`, `.webp` or `.avif` extension. The illustration remains the fallback when no photo is provided.

## Gear

```sh
npm run add -- gear example-combo --dry-run \
  --name "Example combo" --category amps --status Research \
  --summary "A candidate for quiet practice." --url "https://example.org/amp"
```

The gear overview reads [gear.json](src/data/gear.json). Categories are `amps`, `pedalboards` and `accessories`. Use `Owned`, `On loan`, `Research`, `Former` or `Project` for status. A public HTTPS reference is optional. Longer stories and setup details belong in [the gear pages](src/content/docs/gear/).

## Song

```sh
npm run add -- song example-study --dry-run \
  --title "Example Study" --artist "Example Player" \
  --lesson "https://example.org/lesson" --guitar ibanez-acoustic \
  --tuning Standard --capo 0
```

The songbook reads [songs.json](src/data/songs.json). Include at least one public HTTPS link with `--chords` or `--lesson`. Link to material you can share without reproducing the music, tabs or lyrics. Optional fields include `--chord-label`, `--guitar` (an instrument ID), `--tuning`, `--capo` (0 through 12) and a **public** `--note`. Save your own progress, setup and reminders in the songbook’s local controls.

## Review before publishing

1. Inspect the new page and changed JSON. The generator checks fields and rejects duplicate IDs, conflicting page paths and likely private values. It cannot verify facts or detect every sensitive detail.
2. Run `npm test` and `npm run build`. The build checks public data, routes, linked sections and assets. Review privacy warnings even when the build succeeds.
3. Use `npm run preview` to check the result locally. No generator command publishes the site.
4. Optionally run `npm run check:external` after building. This checks reviewed HTTPS hosts using HEAD requests. Redirects, blocked probes, timeouts and unreviewed hosts are advisory. Review new public domains before adding them to `referenceHosts` in [check-links.mjs](scripts/check-links.mjs).
