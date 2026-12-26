# Picofuzz benchmark

This directory contains scripts for running picofuzz benchmarks on latest typeberry docker image.

## Scripts

### `setup.sh`

Prepares the environment for benchmark tests:
- Installs npm dependencies
- Builds the picofuzz Docker image
- Creates result directories

**Usage:**
```bash
./setup.sh
```

### `index.ts`

Runs all benchmark tests and generates a comparison report:
- Runs picofuzz tests: `fallback`, `safrole`, `storage`, `storage_light`
- Supports 3-way Release vs Main vs PR comparison when `TYPEBERRY_RELEASE_IMAGE` and `TYPEBERRY_MAIN_IMAGE` are set
- Falls back to fetching the release baseline from `https://typeberry.fluffylabs.dev/` when `TYPEBERRY_RELEASE_IMAGE` is unset
- Writes per-target CSV files to `./picofuzz-result/{release,main,pr}/` and a markdown report to `./benchmark-report.md`

**Usage:**
```bash
npm start
```

**Environment Variables:**
- `TYPEBERRY_PR_IMAGE` (fallback: `TYPEBERRY_IMAGE`, default: `typeberry:test`)
- `TYPEBERRY_MAIN_IMAGE` (optional; enables 3-way comparison with `main`)
- `TYPEBERRY_RELEASE_IMAGE` (optional; falls back to `https://typeberry.fluffylabs.dev/`)
- `TYPEBERRY_PR_LABEL`, `TYPEBERRY_MAIN_LABEL`, `TYPEBERRY_RELEASE_LABEL` (optional report labels)
- `RUNNER_HARDWARE` (optional hardware label shown in report header)
- `STATE_BACKEND` (optional state backend override forwarded to tests)

## Running Locally

To run benchmarks locally:

```bash
# 1. Provision the typeberry image(s)
TARGET=docker VERSION=next bash .github/actions/provision-typeberry/provision.sh
docker tag typeberry:test typeberry:main
docker pull --platform=linux/amd64 ghcr.io/fluffylabs/typeberry:latest
docker tag ghcr.io/fluffylabs/typeberry:latest typeberry:release

# Or load a custom PR image
docker load -i typeberry-image.tar
docker tag <image-id> typeberry:pr

# 2. Run setup (builds picofuzz docker image)
npm run setup

# 3. Run 3-way benchmark (or just `npm start` for single image vs remote baseline)
TYPEBERRY_RELEASE_IMAGE=typeberry:release \
TYPEBERRY_MAIN_IMAGE=typeberry:main \
TYPEBERRY_PR_IMAGE=typeberry:pr \
npm start

# 4. View the report
cat benchmark-report.md
```

## Exit Codes

- `0` - All tests passed
- `1` - One or more tests failed
