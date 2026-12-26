import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type BenchmarkTargetResults, formatDiff, generateReport, parseCsvContent, type TestName } from "./report.js";

const csvRow = (
  name: string,
  date: string,
  meanMs: number,
  medianMs: number,
  minMs: number,
  p90Ms: number,
  p99Ms: number,
) => {
  const ns = (ms: number) => Math.round(ms * 1_000_000);
  const cols = [
    name,
    date,
    "1000",
    `${ns(meanMs * 1000)}`,
    `${ns(meanMs)}`,
    `${ns(medianMs)}`,
    `${ns(minMs)}`,
    `${ns(p99Ms * 2)}`,
    `${ns(p99Ms * 2 - minMs)}`,
    "1000000",
    "1000000000000",
    `${ns(minMs)}`,
    `${ns(minMs)}`,
    `${ns(minMs)}`,
    `${ns(medianMs)}`,
    `${ns(medianMs)}`,
    `${ns(p90Ms)}`,
    `${ns(p90Ms)}`,
    `${ns(p99Ms)}`,
    `${ns(p99Ms)}`,
  ];
  return cols.join(",");
};

describe("parseCsvContent", () => {
  it("parses the last non-empty row of a valid 20-column CSV", () => {
    const content = [
      csvRow("@typeberry/jam@0.10.0", "2026-06-30T00:00:00Z", 10, 9, 5, 15, 20),
      csvRow("@typeberry/jam@0.11.0", "2026-07-08T00:00:00Z", 8, 7.5, 4, 12, 18),
      "",
    ].join("\n");

    const parsed = parseCsvContent(content);
    assert.deepEqual(parsed, {
      name: "@typeberry/jam@0.11.0",
      avg_import_ms: 8,
      median_import_ms: 7.5,
      min_import_ms: 4,
      p90_import_ms: 12,
      p99_import_ms: 18,
    });
  });

  it("returns null for empty or malformed CSV content", () => {
    assert.equal(parseCsvContent(""), null);
    assert.equal(parseCsvContent("only,three,cols"), null);
    const badRow = csvRow("@typeberry/jam@0.11.0", "2026-07-08T00:00:00Z", 8, 7, 4, 12, 18).replace(
      ",8000000,",
      ",NaN,",
    );
    assert.equal(parseCsvContent(badRow), null);
  });
});

describe("formatDiff", () => {
  it("marks regressions, improvements, no-change, and zero baseline", () => {
    assert.match(formatDiff(10, 12), /🔴 \+2\.00ms \(\+20\.00%\)/);
    assert.match(formatDiff(10, 8), /🟢 -2\.00ms \(-20\.00%\)/);
    assert.match(formatDiff(10, 10.5), /≈ \+0\.50ms \(\+5\.00%\)/);
    assert.equal(formatDiff(0, 5), "+5.00ms (N/A)");
  });
});

describe("generateReport", () => {
  it("renders a 3-way Release vs Main vs PR table", () => {
    const results = new Map<TestName, BenchmarkTargetResults>([
      [
        "fallback",
        {
          release: {
            name: "@typeberry/jam@0.11.0",
            avg_import_ms: 10,
            median_import_ms: 9,
            min_import_ms: 5,
            p90_import_ms: 14,
            p99_import_ms: 18,
          },
          main: {
            name: "@typeberry/jam@0.11.0",
            avg_import_ms: 8,
            median_import_ms: 7,
            min_import_ms: 4,
            p90_import_ms: 12,
            p99_import_ms: 16,
          },
          pr: {
            name: "@typeberry/jam@0.11.0",
            avg_import_ms: 6,
            median_import_ms: 5,
            min_import_ms: 4,
            p90_import_ms: 9,
            p99_import_ms: 12,
          },
        },
      ],
    ]);

    const report = generateReport(results, {
      releaseLabel: "0.11.0",
      mainLabel: "next (d9f3da2)",
      prLabel: "PR #1036 (abc1234)",
      runnerInfo: "perf (xnote)",
    });

    assert.match(report, /\*\*Release:\*\* `0\.11\.0`/);
    assert.match(report, /\*\*Main:\*\* `next \(d9f3da2\)`/);
    assert.match(report, /\*\*PR:\*\* `PR #1036 \(abc1234\)`/);
    assert.match(
      report,
      /\| Metric \| Release \(0\.11\.0\) \| Main \(next \(d9f3da2\)\) \| PR \(PR #1036 \(abc1234\)\) \| PR vs Release \| PR vs Main \|/,
    );
    assert.match(
      report,
      /\| mean \| 10\.00ms \| 8\.00ms \| 6\.00ms \| 🟢 -4\.00ms \(-40\.00%\) \| 🟢 -2\.00ms \(-25\.00%\) \|/,
    );
  });

  it("renders N/A when release baseline is missing in 3-way mode", () => {
    const results = new Map<TestName, BenchmarkTargetResults>([
      [
        "safrole",
        {
          release: null,
          main: {
            name: "@typeberry/jam@0.11.0",
            avg_import_ms: 8,
            median_import_ms: 7,
            min_import_ms: 4,
            p90_import_ms: 12,
            p99_import_ms: 16,
          },
          pr: {
            name: "@typeberry/jam@0.11.0",
            avg_import_ms: 8.2,
            median_import_ms: 7.1,
            min_import_ms: 4,
            p90_import_ms: 12.1,
            p99_import_ms: 16.2,
          },
        },
      ],
    ]);

    const report = generateReport(results, { mainLabel: "next", prLabel: "PR #10" });
    assert.match(report, /\| mean \| N\/A \| 8\.00ms \| 8\.20ms \| N\/A \| ≈ \+0\.20ms \(\+2\.50%\) \|/);
  });

  it("falls back to compact 4-column table when main baseline is not configured", () => {
    const results = new Map<TestName, BenchmarkTargetResults>([
      [
        "storage",
        {
          release: {
            name: "@typeberry/jam@0.11.0",
            avg_import_ms: 10,
            median_import_ms: 9,
            min_import_ms: 5,
            p90_import_ms: 14,
            p99_import_ms: 18,
          },
          main: null,
          pr: {
            name: "@typeberry/jam@0.11.0",
            avg_import_ms: 12,
            median_import_ms: 11,
            min_import_ms: 6,
            p90_import_ms: 17,
            p99_import_ms: 21,
          },
        },
      ],
    ]);

    const report = generateReport(results, { releaseLabel: "typeberry.fluffylabs.dev", prLabel: "typeberry:test" });
    assert.match(report, /\| Metric \| typeberry\.fluffylabs\.dev \| typeberry:test \| Difference \|/);
    assert.doesNotMatch(report, /PR vs Main/);
  });

  it("renders failure message when PR results are missing", () => {
    const results = new Map<TestName, BenchmarkTargetResults>([
      [
        "storage_light",
        {
          release: null,
          main: null,
          pr: null,
        },
      ],
    ]);

    const report = generateReport(results);
    assert.match(report, /### storage_light\n\n❌ Test failed or no results/);
  });
});
