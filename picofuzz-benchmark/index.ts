import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  type BenchmarkTargetResults,
  generateReport,
  parseCsvContent,
  TESTS,
  type TestName,
  type TestStats,
} from "./report.js";

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, "..");
process.chdir(WORKSPACE_ROOT);

const BASELINE_URL = "https://typeberry.fluffylabs.dev";
const RESULT_DIR = path.join(WORKSPACE_ROOT, "picofuzz-result");
const REPORT_FILE = path.join(WORKSPACE_ROOT, "benchmark-report.md");

const PR_IMAGE = process.env.TYPEBERRY_PR_IMAGE || process.env.TYPEBERRY_IMAGE || "typeberry:test";
const MAIN_IMAGE = process.env.TYPEBERRY_MAIN_IMAGE ?? "";
const RELEASE_IMAGE = process.env.TYPEBERRY_RELEASE_IMAGE ?? "";

const PR_LABEL = process.env.TYPEBERRY_PR_LABEL || PR_IMAGE;
const MAIN_LABEL = process.env.TYPEBERRY_MAIN_LABEL || MAIN_IMAGE;
const RELEASE_LABEL = process.env.TYPEBERRY_RELEASE_LABEL || RELEASE_IMAGE || "typeberry.fluffylabs.dev";
const RUNNER_INFO = process.env.RUNNER_HARDWARE || undefined;

type TargetName = "release" | "main" | "pr";

async function downloadBaseline(test: TestName): Promise<TestStats | null> {
  const url = `${BASELINE_URL}/${test}.csv`;
  console.log(`Fetching baseline for ${test} from ${url}...`);

  try {
    const response = await fetch(url);
    if (!response.ok) {
      console.warn(`No baseline found for ${test}`);
      return null;
    }

    const content = await response.text();
    const parsed = parseCsvContent(content);
    if (!parsed) {
      console.warn(`Baseline for ${test} has insufficient or invalid data`);
      return null;
    }
    return parsed;
  } catch (error) {
    console.error(`Error fetching baseline for ${test}:`, error);
    return null;
  }
}

function parseCSV(filePath: string): TestStats | null {
  if (!fs.existsSync(filePath)) {
    console.warn(`CSV file not found: ${filePath}`);
    return null;
  }

  const content = fs.readFileSync(filePath, "utf8");
  return parseCsvContent(content);
}

function getTargetDir(target: TargetName): string {
  return path.join(RESULT_DIR, target);
}

function removeStaleCsv(targetDir: string, test: TestName): void {
  const csvPath = path.join(targetDir, `${test}.csv`);
  if (fs.existsSync(csvPath)) {
    fs.rmSync(csvPath, { force: true });
  }
}

async function runTestForTarget(test: TestName, target: TargetName, image: string): Promise<boolean> {
  const targetDir = getTargetDir(target);
  fs.mkdirSync(targetDir, { recursive: true });
  removeStaleCsv(targetDir, test);

  console.log(`\n==> Running ${test} [${target}: ${image}]...`);

  const tsxBin = path.join(WORKSPACE_ROOT, "node_modules", ".bin", "tsx");
  const command = fs.existsSync(tsxBin) ? tsxBin : "npx";
  const args = fs.existsSync(tsxBin)
    ? ["--test", `tests/picofuzz/${test}.test.ts`]
    : ["tsx", "--test", `tests/picofuzz/${test}.test.ts`];

  const exitCode = await new Promise<number | null>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: WORKSPACE_ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        TYPEBERRY_IMAGE: image,
        PICOFUZZ_RESULT_DIR: targetDir,
      },
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code));
  });

  if (exitCode !== 0) {
    console.error(`❌ ${test} [${target}] failed (exit code: ${exitCode})`);
    return false;
  }

  console.log(`✅ ${test} [${target}] completed`);
  return true;
}

async function main() {
  console.log("==> Starting picofuzz benchmark tests...");
  console.log(`    Release: ${RELEASE_IMAGE ? `${RELEASE_LABEL} (${RELEASE_IMAGE})` : `remote (${BASELINE_URL})`}`);
  if (MAIN_IMAGE) {
    console.log(`    Main:    ${MAIN_LABEL} (${MAIN_IMAGE})`);
  }
  console.log(`    PR:      ${PR_LABEL} (${PR_IMAGE})`);

  const results = new Map<TestName, BenchmarkTargetResults>();
  const prResults = new Map<TestName, boolean>();

  for (const test of TESTS) {
    let releaseStats: TestStats | null = null;
    if (RELEASE_IMAGE) {
      const ok = await runTestForTarget(test, "release", RELEASE_IMAGE);
      if (ok) {
        releaseStats = parseCSV(path.join(getTargetDir("release"), `${test}.csv`));
      } else {
        console.warn(`⚠️ Release baseline failed for ${test}; continuing with N/A`);
      }
    } else {
      releaseStats = await downloadBaseline(test);
    }

    let mainStats: TestStats | null = null;
    if (MAIN_IMAGE) {
      const ok = await runTestForTarget(test, "main", MAIN_IMAGE);
      if (ok) {
        mainStats = parseCSV(path.join(getTargetDir("main"), `${test}.csv`));
      } else {
        console.warn(`⚠️ Main baseline failed for ${test}; continuing with N/A`);
      }
    }

    const prOk = await runTestForTarget(test, "pr", PR_IMAGE);
    prResults.set(test, prOk);
    const prStats = prOk ? parseCSV(path.join(getTargetDir("pr"), `${test}.csv`)) : null;

    results.set(test, {
      release: releaseStats,
      main: mainStats,
      pr: prStats,
    });
  }

  const report = generateReport(results, {
    releaseLabel: RELEASE_LABEL,
    mainLabel: MAIN_IMAGE ? MAIN_LABEL : undefined,
    prLabel: PR_LABEL,
    runnerInfo: RUNNER_INFO,
  });

  fs.writeFileSync(REPORT_FILE, report);
  console.log(`\n✅ Report written to ${REPORT_FILE}`);

  console.log("\n=== PR Test Summary ===");
  for (const test of TESTS) {
    const status = prResults.get(test) ? "✅" : "❌";
    console.log(`${status} ${test}`);
  }

  const allPrPassed = Array.from(prResults.values()).every((v) => v);
  if (!allPrPassed) {
    console.error("\n❌ Some PR benchmark tests failed");
    process.exit(1);
  }

  console.log("\n✅ All PR benchmark tests passed!");
}

main().catch((error) => {
  console.error("Error running benchmark:", error);
  process.exit(1);
});
