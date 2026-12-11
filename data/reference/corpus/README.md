# Original source regression corpus

Repository owner confirmed Public and explicitly authorized storing project source samples on 25/11/2026. Keep the four original files in `data/reference/` byte-identical. Add only project files covered by authorization; exclude unrelated files, secrets and personal data. No automatic upload from the offline app.

- Store each accessible authorized original using a unique stable name (source type, cutoff, original name, short SHA); do not overwrite, edit, normalize, or reconstruct. Deduplicate by SHA-256.
- Register each source in `../SOURCE_CORPUS.json` with path under this folder, SHA-256, Git blob SHA-1, size_bytes, type, sheet, cutoff and evidence, manualDate if necessary, unitCount, projectRowCount when relevant, expectedColumns and independently checked goldenSums. Never generate golden expected values with the importer under test.
- Run `tools/verify_reference_files.py` and `tests/source-corpus.spec.ts` as part of existing CI. Additional sources are test-only, not embedded in the offline HTML.
- `pendingOriginals` lists original files not yet accessible as raw bytes. They are **not** committed or tested. Replace pending entry only when actual original is obtained and verified. Do not represent the generated report workbook as a source.

## Lossless transfer when direct attachment upload is unavailable

For an accessible authorized Excel attachment, encode original bytes as numbered Base64 text chunks, transfer chunks without omission or reordering, decode using GitHub blob base64 encoding, verify the returned Git blob SHA-1 against the original, and commit the original `.xlsx` under `corpus/`. CI must verify byte length, SHA-256, Git blob SHA-1 and ZIP integrity. No workbook re-saving, no CSV/JSON substitution. Base64 is transport only; do not retain duplicate text payloads in the repository. If raw bytes cannot be accessed, keep pending; do not fabricate a replacement. First verified example: `DISB_20261122`.
