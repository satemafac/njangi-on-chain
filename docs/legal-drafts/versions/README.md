# Legal document versions

Every version of a legal document that is not the current one: the earlier
versions members accepted (Terms §17 and Privacy Policy "Changes" promise
they stay available in the app), and an upcoming version announced before it
takes effect. Served at `/legal/<doc>/<version>`.

- File name: `<basename>.<version>.<lang>.md`, with the same basenames as the
  current files (`terms-of-service`, `privacy-policy`, `risk-disclosure`),
  one file per language (`en`, `fr`).
- Each file is the exact text as published, copied from git; never edit one.
  The frontmatter `version` must match the file name (the build checks).
- List each version in `src/lib/legal-versions.ts`: `EARLIER_LEGAL_VERSIONS`
  for an earlier one, `UPCOMING_LEGAL_RELEASE` for an upcoming one.

| File | Copied from | Live |
|---|---|---|
| `privacy-policy.1.0.0.*` | `3878feb` | 2026-06-12 to 2026-07-05 (the 2026-06-14 text; the 06-12 one differed only in the brand name) |
| `privacy-policy.1.1.0.*` | `61effe1` | 2026-07-05 to 2026-10-01 |

Terms 1.0.0 and Risk Disclosure 1.0.0 are still current. Their text changed
on 2026-10-01 without a version bump, so the earlier 1.0.0 wording is only in
git (`3878feb`).

At a release, copy each document's current files here under its current
version before replacing them, and move that version into
`EARLIER_LEGAL_VERSIONS`.
