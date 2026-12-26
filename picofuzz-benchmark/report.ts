export const TESTS = ["fallback", "safrole", "storage", "storage_light"] as const;

export type TestName = (typeof TESTS)[number];

export interface TestStats {
  name: string;
  avg_import_ms: number;
  median_import_ms: number;
  min_import_ms: number;
  p90_import_ms: number;
  p99_import_ms: number;
}

export interface BenchmarkTargetResults {
  release: TestStats | null;
  main: TestStats | null;
  pr: TestStats | null;
}

export interface ReportOptions {
  releaseLabel?: string;
  mainLabel?: string;
  prLabel?: string;
  runnerInfo?: string;
}

const THRESHOLD = 0.1; // 10% difference is considered no-change.
const MIN_CSV_COLUMNS = 20;

function nsToMs(ns: number): number {
  return ns / 1_000_000;
}

function parseMetricMs(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") {
    return null;
  }
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    return null;
  }
  return nsToMs(value);
}

export function parseCsvContent(content: string): TestStats | null {
  const lines = content
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return null;
  }

  const lastLine = lines[lines.length - 1];
  const values = lastLine.split(",");
  if (values.length < MIN_CSV_COLUMNS) {
    return null;
  }

  const avg = parseMetricMs(values[4]);
  const median = parseMetricMs(values[5]);
  const min = parseMetricMs(values[6]);
  const p90 = parseMetricMs(values[17]);
  const p99 = parseMetricMs(values[19]);

  if (avg === null || median === null || min === null || p90 === null || p99 === null) {
    return null;
  }

  return {
    name: values[0],
    avg_import_ms: avg,
    median_import_ms: median,
    min_import_ms: min,
    p90_import_ms: p90,
    p99_import_ms: p99,
  };
}

export function formatDiff(baseline: number, current: number): string {
  const diff = current - baseline;
  if (baseline === 0) {
    const sign = diff > 0 ? "+" : "";
    return `${sign}${diff.toFixed(2)}ms (N/A)`;
  }
  const percentDiff = ((diff / baseline) * 100).toFixed(2);
  const sign = diff > 0 ? "+" : "";
  const emoji = Math.abs(diff) < baseline * THRESHOLD ? "≈" : diff > 0 ? "🔴" : "🟢";
  return `${emoji} ${sign}${diff.toFixed(2)}ms (${sign}${percentDiff}%)`;
}

function formatMs(stats: TestStats | null, value: (s: TestStats) => number): string {
  return stats ? `${value(stats).toFixed(2)}ms` : "N/A";
}

function formatComparison(baseline: TestStats | null, current: TestStats, value: (s: TestStats) => number): string {
  return baseline ? formatDiff(value(baseline), value(current)) : "N/A";
}

const METRICS: { label: string; get: (s: TestStats) => number }[] = [
  { label: "min", get: (s) => s.min_import_ms },
  { label: "mean", get: (s) => s.avg_import_ms },
  { label: "median", get: (s) => s.median_import_ms },
  { label: "p90", get: (s) => s.p90_import_ms },
  { label: "p99", get: (s) => s.p99_import_ms },
];

export function generateReport(results: Map<TestName, BenchmarkTargetResults>, options: ReportOptions = {}): string {
  let report = "## Picofuzz Benchmark Results\n\n";

  const metaParts: string[] = [];
  if (options.releaseLabel) {
    metaParts.push(`**Release:** \`${options.releaseLabel}\``);
  }
  if (options.mainLabel) {
    metaParts.push(`**Main:** \`${options.mainLabel}\``);
  }
  if (options.prLabel) {
    metaParts.push(`**PR:** \`${options.prLabel}\``);
  }
  if (options.runnerInfo) {
    metaParts.push(`**Runner:** \`${options.runnerInfo}\``);
  }
  if (metaParts.length > 0) {
    report += `${metaParts.join(" · ")}\n\n`;
  }

  for (const test of TESTS) {
    const result = results.get(test);
    if (!result) continue;

    const { release, main, pr } = result;
    report += `### ${test}\n\n`;

    if (!pr) {
      report += "❌ Test failed or no results\n\n";
      continue;
    }

    const useThreeWay = main !== null || Boolean(options.mainLabel);
    if (useThreeWay) {
      const releaseCol = options.releaseLabel ?? release?.name ?? "Release";
      const mainCol = options.mainLabel ?? main?.name ?? "Main";
      const prCol = options.prLabel ?? pr.name;
      report += `| Metric | Release (${releaseCol}) | Main (${mainCol}) | PR (${prCol}) | PR vs Release | PR vs Main |\n`;
      report += "|--------|----------|------|----|---------------|------------|\n";

      for (const metric of METRICS) {
        report +=
          `| ${metric.label} | ${formatMs(release, metric.get)} | ${formatMs(main, metric.get)} | ${formatMs(pr, metric.get)} ` +
          `| ${formatComparison(release, pr, metric.get)} | ${formatComparison(main, pr, metric.get)} |\n`;
      }
    } else {
      const baselineCol = options.releaseLabel ?? release?.name ?? "Baseline";
      const prCol = options.prLabel ?? pr.name;
      report += `| Metric | ${baselineCol} | ${prCol} | Difference |\n`;
      report += "|--------|----------|---------|------------|\n";

      for (const metric of METRICS) {
        const diff = release ? formatDiff(metric.get(release), metric.get(pr)) : "Baseline not available";
        report += `| ${metric.label} | ${formatMs(release, metric.get)} | ${formatMs(pr, metric.get)} | ${diff} |\n`;
      }
    }

    report += "\n";
  }

  report += "\n---\n";
  report += "🤖 Automated benchmark";

  return report;
}
