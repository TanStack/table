# Table benchmarks

Compares speed, memory and bundle size of three `@tanstack/table-core` versions: the last v8 release, the first v9 release, and the newest v9. Each run writes one report. Benchmarks run by hand on your machine, never in CI.

## Run

```sh
cd benchmarks
pnpm install
pnpm exec playwright install chromium
pnpm bench
```

Close other apps first and leave the machine alone while it runs. The report fills in as scenarios finish, so you can open it early and reload.

| Command                            | What it does                                                       |
| ---------------------------------- | ------------------------------------------------------------------ |
| `pnpm bench`                       | Measures the installed latest release. Writes `reports/<version>/` |
| `pnpm bench --local`               | Measures this checkout in place of the latest release              |
| `pnpm bench --only sort,core-flat` | Runs some groups or scenario ids                                   |
| `pnpm bench --quick`               | Skips sizes above 10,000                                           |
| `pnpm report <folder>`             | Rebuilds a report from its saved results after a template change   |
| `pnpm update-latest`               | Installs the newest release                                        |
| `pnpm test`                        | Checks that every version returns the same output                  |

`--local`, `--only` and `--quick` write to `reports/local/`, which git ignores. `--local` rebuilds `table-core` when its source is newer than its build.

## How it measures

- **Browser.** Each case runs in a new Chromium page that holds one version.
- **Speed.** The median of at least 5 samples after a warm-up. Every sample uses a fresh table, and earlier stages, such as creating rows before a sort, are not timed.
- **Memory.** Heap that remains after garbage collection, without the data passed to the table.
- **Bundle size.** Minified and Brotli-compressed, with dependencies included.
- **Noise.** Each scenario measures the newest version a second time at its largest size. The report shows how far apart the two readings are.
- **Output.** Each run compares a hash of the output between versions, and the report names any scenario and size that differs. Averages leave out a scenario whose output differs at its largest size.

A version that crashes or takes longer than two minutes shows "no result" at that size, is not tried at larger ones, and is listed at the top of the report.

## Add a scenario

Add an entry to a file in `src/scenarios/`. `prepare` is not timed and `run` is. Return the output from `run` so versions can be compared. The two drivers in `src/drivers/` hide most API differences, and `major` is there for the rest. Then run `pnpm test`.

This folder has its own `pnpm-workspace.yaml` because the root workspace replaces every `@tanstack/table-core` with local source.
