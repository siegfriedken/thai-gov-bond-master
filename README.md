# Thai Government Bond Calculator V4.1.1

[Production](https://thai-gov-bond-calculator-siegfriedken-4066.vercel.app/) · [Public preview including sale quote comparison](https://thai-gov-bond-calculator-2459vt0f4-siegfriedken-4066.vercel.app/) · [Bond Master](public/bonds.json) · [Worker status](public/status.json)

[Command Center ภาษาไทย](COMMAND_CENTER.md)

## Runtime and permissions

The worker uses the dedicated public repository `siegfriedken/thai-gov-bond-master` on the Owner’s linked account. This repository hosts the deterministic worker, revision history, and JSON feed. Vercel serves the calculator from the existing project. Use only standard GitHub-hosted runners on a public repository under the 0 THB constraint. The job explicitly skips a private repository. The cron expression targets one check per five minutes and deeper document retrieval about once per hour. GitHub schedules can be delayed, and public workflows can be disabled after a long period of inactivity. No new ChatGPT task is needed.

The workflow runs after changes to its code or tests and accepts manual dispatch. Its default-branch schedule is configured every five minutes. Production acceptance requires a successful run triggered by the schedule and a readable validated public feed. Only a successful scheduled check can clear the calculator freshness warning. A recent push or manual check cannot clear a warning for a late or failed scheduled run.

The issue notification step sends only deduplicated, eligible events to the repository owner as the assignee. GitHub sends any email under the user's notification preferences. Confirm actual email delivery before reporting that email is operational. The workflow needs its scoped contents/issue write permissions, uses no new long-lived secret, and contains no LINE credentials. The same event outbox can supply a future LINE transport.

## Evidence and publication

- `public/bonds.json` starts at validated production revision 2. `public/status.json` is written by a runner and carries the actual source status, pending count, timestamps and revision.
- `tools/discover.mjs` extends the V4.1 checker. It checks public PDMO announcements and BOT bond, payment and holiday listings. It follows allowed official links, respects robots directives, caps downloads and reports unavailable sources. ThaiBMA iBondX automation is excluded under its terms.
- Automatic registrar enrichment requires a checksum-valid ISIN, nonconflicting existing terms, and explicit dated calendar evidence. For XI, the corresponding published payment event must match the bond's contractual coupon. Announcements and new or changed issue terms with insufficient structured evidence stay pending.
- For new issues or changes to material terms and bank holidays, reviewed evidence binds exact official source hashes to the verified terms. The scheduled job rechecks source bytes and field consistency and only then publishes. An unseen PDF or changed hash never overwrites a verified record on its own.
- `worker/reviewed.json` accepts reviewed objects with `approved`, `previousHash` (null for a new symbol), `record`, and `evidence` entries containing `url`, `hash` (SHA-256 of original source bytes) and `quote` (a concise locating excerpt). A reviewed calendar may be placed in `worker/reviewed-calendar.json` with the equivalent approval, previous hash, calendar, and BOT evidence. Review and validation are required for changes to holidays even if they are publicly announced.
- The worker holds publication during coverage errors, maintains SHA-256 evidence and a revision history, and saves prior catalogs in `worker/backups/`. It commits the changed data and health state together. To prepare a rollback, use `node tools/restore-master.mjs TARGET_REVISION EXPECTED_CURRENT_REVISION`, review the diff, and commit all changes together. Rollback publishes a new revision number and pauses automatic publication so the rejected change does not reappear on the next check.
- Production remains a static calculator. The V4.1.1 calculator reads the worker feed when available, verifies its schema and revision, and falls back to the existing master, bundled snapshot, or validated browser copy. Refresh leaves the investment values intact.

## Checks

```sh
node --test test/*.test.mjs
```

The GitHub workflow pins the checkout action revision. The official workbook reader uses Python 3 with pinned openpyxl and et-xmlfile. Tests use no commercial APIs, LLMs or live notification send. The bundled logs under `test/` label local and hosted manual runs separately from scheduled evidence.

## Releases already verified

- V4.1 production `dpl_3JcHQJa8FiVGM3bywYryz4MPzPD4`
- V4.1.1 preview `dpl_2JLp9JaFSXeSY3q6LcNXaEhWVEce`
- Protected read-only hosted source check `dpl_CrefRViCky4iXTBdPekryW5Q8KUx` reference from the QA log

## Approved release order

1. Release the V4 fixes only after verifying a scheduled run, the health timestamp, and the public calculator at the existing Production URL. Keep the last working deployment available for rollback.
2. V5.0 adds a signed-in portfolio with holdings that members can add, edit, remove and reopen across devices. Show invested amounts, interest, dated cash flows, net returns, a bond series comparison and a coupon calendar. The guest calculator remains usable without signing in or saving investment data. Show the Privacy Notice before collection and allow members to export and delete their data.
3. V5.1 enables the Owner dashboard. It shows portfolio data and financial totals only for members with active sharing consent, records access to sensitive data, and authorizes CSV and Excel exports on the server. Revoking consent removes future Admin access. Users cannot grant themselves an Admin role or read other members' holdings.

For V5, evaluate [Supabase Free](https://supabase.com/pricing) against [Firebase Spark](https://firebase.google.com/pricing). Supabase fits the PostgreSQL Row Level Security requirement. Assess a free sign-in flow for external members because [built-in email delivery](https://supabase.com/docs/guides/auth/auth-smtp) is limited to project team addresses. Keep all elevated credentials server-side. Collect only account and portfolio data required for the feature. Test with three synthetic members and a separate Admin, including isolation, authentication, holdings changes, consent and Admin permissions, before any real user can register. Use the existing Vercel project and URL with a 0 THB additional budget.
