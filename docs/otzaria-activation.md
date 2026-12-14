# Otzaria activation — disabled until approval

This is an independently implemented, exact-reference adapter. No Otzaria books, metadata, software or written permission are bundled. Sefaria remains available as before. The site displays the required Otzaria attribution plus each edition's attribution and license. No approved source text is copied into forum posts by the lookup toolbar.

## Activation checklist

1. Obtain express written permission for public use from Otzaria; confirm allowed source editions and any additional obligations (including share-alike, redistribution and attribution). Confirm NetFree access to https://beis-hamidrash.pages.dev/ from a NetFree-filtered connection and keep evidence. No advertising, fees or commercial use.
2. With the authorized export format, normalize **only explicitly approved** editions into a private JSON file (not in this public repository). The sample below contains no books; it is a schema illustration, not a valid approval.
3. Use `node scripts/prepare-otzaria.mjs approved.json import.sql`. Review the generated inactive release; keep SQL and private approval correspondence out of Git. Import via `npx wrangler d1 execute DB --remote --file /private/path/import.sql`. For large libraries use reviewed batches respecting D1 import limits; do not activate partial imports.
4. Verify expected passage counts, book permissions, matching normalized references, license obligations, and the correction-email routing agreed with the providers. Then activate only the exact release after verifying its contents:
   `npx wrangler d1 execute DB --remote --command "UPDATE otzaria_releases SET active=0 WHERE active=1; UPDATE otzaria_releases SET active=1 WHERE release_id='APPROVED_RELEASE_ID' AND EXISTS (SELECT 1 FROM otzaria_passages WHERE release_id='APPROVED_RELEASE_ID');"`
   Use an actual existing release ID verified beforehand. Deactivate immediately if permission changes: `UPDATE otzaria_releases SET active=0 WHERE active=1;`
5. Check the reader and lookup on the deployed site with an approved source and a missing source. Corrections by approved accounts are queued via the existing mail outbox; Sefaria receives reports now, and both Sefaria and Otzaria receive reports after activation. Confirm with both projects that these recipients and report routing are appropriate. Reports do not include account information; users are instructed not to include personal details. The system does not edit book texts.

Every new release requires renewed explicit review of its allowed editions. No upstream automatic downloads, wildcard permissions, or metadata copying. Entries outside the active release cannot be served. Existing Sefaria fallback is independent. The current parser supports the refs described in source-references.md; mapping the actual Otzaria export and expanding recognition to its complete catalog require the approved schema/data. Full-text library search and a native Otzaria plugin are not implemented here.

JSON shape (illustration only; no real approvals or sources):
```json
{
 "releaseId":"REPLACE_WITH_PINNED_RELEASE",
 "writtenPermission":false,
 "netfreeConfirmed":false,
 "nonCommercial":true,
 "permissionRef":"",
 "netfreeEvidence":"",
 "books":[
  {"id":"","redistributionAllowed":false,"private":true,"redistributionEvidence":"","license":"","attribution":"","passages":[{"ref":"Bava Metzia.71b","title":"","version":"","paragraphs":[]}]}
 ]
}
```

## Staged archive importer (branch otzaria-approved-import)
The published archive is large; confirm Cloudflare D1 capacity for the **uncompressed permitted subset**, backup implications and costs before staging. This branch does not provision paid storage or download licensed assets. Prefer dedicated storage if the approved corpus exceeds available capacity.

After permission, obtain the exact approved archive and its SHA-256 digest. Create a private JSON manifest with the existing approval fields, plus `archiveSha256` and per-book `path`, `sha256`, `title`, `version`, `license`, `attribution`, `redistributionEvidence`, `redistributionAllowed:true`, `private:false`, and optional `references` mapping a canonical citation to a reviewed inclusive 1-based line range. Only exact allowlisted UTF-8 TXT files are read. No guessing source origins from filenames; no private material and no unapproved archives. Other formats, markup fidelity, links and footnotes are not automatically imported.

Run `python3 scripts/import-approved-archive.py /private/archive.zip /private/approved.json /private/new-output`. It emits small inactive SQL batches and checksums with a completion report only after successful processing. Review book permissions, displayed text and citation maps. Run `node scripts/activate-approved-archive.mjs /private/new-output --stage`, confirm counts and capacity, then `node scripts/activate-approved-archive.mjs /private/new-output --activate`. The command refuses to activate if another release is active or counts differ; inspect the returned active flag. Never store the archive, manifest or generated files in this public repository. Partial import is not active, and requires cleanup before a fresh attempt.

The new library browser exposes only active books, searchable by title and readable in small chunks; canonical reference lookup is available where a mapping was supplied. It is not a full-text search engine. All pages retain attribution. The synthetic fixture exercises the import and exclusion rules: `python3 tests/approved-archive-test.py`.
