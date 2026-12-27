# Replay quotes updater

Quote updater for Trading Journal Replay, connected to Firebase project `retocker` (Spark).

- Journal: https://retocker.web.app
- Quotes: https://retocker-replay-quotes.web.app/replay-data/meta.json
- Repository: https://github.com/mishakozlov723-wq/trading-journal-replay-quotes
- Workflow: Actions → **Update replay quotes**
- Schedule: **03:23, 04:23 and 05:23 UTC** daily, processing completed UTC days.

The journal remains a local project. This repository contains only the quote updater, configuration, and tests. Published candles are restored from the quotes site at each run; the 82 MiB starting archive is not committed to GitHub. Journal accounts, trades and UI are not uploaded here.

The dedicated Hosting site, repository variable `FIREBASE_QUOTES_SITE=retocker-replay-quotes`, and `FIREBASE_SERVICE_ACCOUNT_JSON` secret are configured. The deployment account has Firebase Hosting Admin and API Keys Viewer. Hosting Admin applies to all Hosting sites in the project; the workflow targets only `hosting:quotes`. Its private key is held in GitHub Secret, never in the repository or distributable ZIP. The unused extra key was deleted. The working key expires October 3, 2036.

## Operation

For a manual retry, select **Run workflow → mode: update → Run workflow**. Inspect the green/red result and logs. GitHub may delay a scheduled run. After an outage, the updater catches up from the last published candles.

**Bootstrap** is only for initial disaster recovery from the journal's bundled archive. It preserves its original generation timestamp and adds checksums without requesting new candles. Do not select bootstrap for routine updates: it can restore an older snapshot.

The production workflow uses OANDA Practice. The nine direct instruments use BID candles, including a seven-day overlap. DXY is calculated separately from six midpoint series. The complete quote snapshot is validated before Firebase publication.

## Synthetic DXY

The archive starts with the January 2019 trading sessions. Each minute uses the six simultaneous OANDA M1 midpoint opens and closes, with the [USDX formula](https://www.ice.com/publicdocs/futures_us/ICE_Dollar_Index_FAQ.pdf) in `tools/dxy-source.mjs`. Missing component minutes are skipped. High and low use the observed minute endpoints. Intraminute extremes can differ from the official tick index. Replay receives yearly M5 files and a matching H1 archive and groups higher timeframes at the New York session boundary.

`static/dxy` holds the verified migration seed. Once the live manifest identifies the synthetic series, the updater always starts from the published archive. It verifies the final archived UTC day against fresh OANDA minutes and appends completed days including any catch-up period. A DXY-specific download or overlap failure retains the prior DXY while other instruments can publish. The last workflow step reports that failure for retry. The no-publication check fails immediately on a DXY error.

To reproduce the initial seed, run **Stage DXY from OANDA M1 (no publication)**, then download its artifacts into a clean directory with `gh run download RUN_ID -D dxy-input`. Build into a separate directory using Node 22 or later. The exclusive cutoff below reproduces the December 2026 migration. Use the actual cutoff of the artifacts for a later build.

```sh
node --input-type=module -e "import {buildSeed} from './tools/dxy-bars.mjs'; await buildSeed('dxy-input','dxy-candidate',Date.UTC(2026,11,27))"
```

The previous HistData snapshot remains in Git at `da12508`. Restoring a prior data version also requires reverting the migration code or it will migrate again on the next run. The old HistData and Dukascopy build scripts are historical tools only.

Replay checks metadata when entering the lobby, reloads changed data and verifies checksums. An active session continues with its loaded data. Return to period selection to see new dates.

## Local development

```powershell
npm ci
npm test
node tools/audit.mjs
```

`REPLAY_SOURCE_URL=https://retocker-replay-quotes.web.app/replay-data/` restores the published snapshot. Without that variable, the updater operates on local seed files. Use `node jforex-check.mjs --prepare`, run the SDK reader with the resulting dates, then `node jforex-update.mjs`. The old `tools/update.mjs` CLI uses the blocked legacy feed and is retained for bootstrap and regression tests only. Never manually deploy stale seed files over production. Configure the dedicated site with `node tools/configure.mjs retocker-replay-quotes retocker`.

The initial archive is about 82 MiB; daily restoration uses roughly 2.5 GiB/month plus visitor traffic. Hosting quotas are shared with the journal. The quotes site retains ten releases. Monitor Firebase Hosting Usage and GitHub Actions usage. The tariff was not upgraded.

References: [Firebase Hosting quotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing), [scheduled Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

## Historical JForex recovery (October 2026, superseded)

The production datafeed returned HTTP 202 with an AWS WAF challenge. The replacement reader uses the official JForex SDK over its authenticated demo connection. It reads BID history only and never submits orders. Repository secrets `DUKASCOPY_USERNAME` and `DUKASCOPY_PASSWORD` supply the demo credentials; they must never be committed or placed in command-line arguments.

`jforex-fetch.mjs` runs up to three SDK attempts with separate caches and combines only candles whose prices agree. Failed or empty chunks cannot erase successfully received data. Conflicting candles stop the run. It calls `jforex-update.mjs`, which consumes the SDK CSV export, cross-checks native H1 against M5 high/low, and recovers omitted native hours from matching M5 history. It preserves every existing archived candle and appends only timestamps after the previous final candle. The legacy feed has a few H1 open/close differences and end-of-day M5 extensions; these are checked explicitly and the archive values remain unchanged. Unrelated price differences, missing overlap, mismatched timeframes or invalid exports abort before publication.

The manual **Check JForex history (no publication)** workflow reports raw differences and stages a complete verified snapshot without deploying. This SDK path is separate from the current daily OANDA workflow. Dukascopy advertises ordinary demo accounts as 14-day accounts (https://www.dukascopy.com/swiss/english/forex/demo-fx-account/?mob=0). Continuous operation requires valid demo access: arrange an extension with the provider or replace expired credentials in GitHub Actions secrets and rerun the workflow. This migration does not make demo access permanent.



