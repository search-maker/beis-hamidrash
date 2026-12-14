# Otzaria activation — no books bundled

The production site can deploy this independent code **before** permission, with no active release. Existing Sefaria remains available. No Otzaria book, metadata or permission is included. Only after written approval, NetFree access verification, non-commercial confirmation and edition-specific permissions may an operator prepare a private archive.

## R2 storage

The deployment script checks the dedicated Standard R2 bucket `beis-hamidrash-otzaria`, creates it if R2 access already exists and binds it as `OTZARIA_BOOKS`. If R2 is not accessible, the site can deploy without the binding; no billing subscription is enabled by the script. Keep the bucket private (no r2.dev or custom domain). Check account-wide R2 usage, available D1 space for index rows and token permissions. The script limits a release to 8 GB compressed and 800,000 objects as a conservative guard, not a guarantee of zero billing. No book text is stored in D1 in the archive path.

## After approval

1. Obtain the exact approved ZIP and pin its SHA-256. Build a private JSON manifest with `releaseId`, `archiveSha256`, `writtenPermission:true`, `netfreeConfirmed:true`, `nonCommercial:true`, `permissionRef`, `netfreeEvidence`, and `books`. Each book requires exact `path`, `sha256`, `title`, `version`, `license`, `attribution`, `redistributionEvidence`, `redistributionAllowed:true`, `private:false`; optional `references` maps canonical references to reviewed inclusive 1-based line ranges. Verify licensing obligations (including copyleft, attribution and other report recipients). Do not infer permission from folder names. Confirm the exact archive format first.
2. Run `python3 scripts/import-approved-archive.py /private/archive.zip /private/approved.json /private/new-output`. Only approved UTF-8 TXT entries are read. Each text chunk is compressed and content-addressed; duplicate chunks share objects. SQL contains only the inactive reference index and license metadata. Review the completion manifest, counts, storage estimate and source alignment.
3. Ensure the worker has the private R2 binding; use authenticated `CLOUDFLARE_API_TOKEN` with D1 and R2 permissions. Run `node scripts/activate-approved-archive.mjs /private/new-output --stage` to upload objects and stage the index. Then `node scripts/activate-approved-archive.mjs /private/new-output --activate` checks all objects and index counts before activating. It refuses to replace an existing active release. Inspect the active flag and test the reader. If an import failed, do not activate; use a fresh release ID or clean up the inactive import after review. No automatic merge or activation on receipt of permission.
4. Confirm source corrections routing with both providers. Reports are queued without account details. Exact Otzaria attribution and edition attribution appear on each passage.
5. To deactivate, run `UPDATE otzaria_releases SET active=0 WHERE active=1;` against D1. R2 objects remain private; delete expired inactive releases separately after checking retention rights.

Never commit the archive, private manifests, generated output or keys. The browser supports title search and paginated plain text, plus manually verified canonical mappings; full-text search, full typography, PDFs, links, footnotes and a native Otzaria plugin remain separate work.
