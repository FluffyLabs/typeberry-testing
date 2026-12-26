import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Bytes } from "@typeberry/lib/bytes";
import * as fuzz_proto from "@typeberry/lib/fuzz-proto";
import { HASH_SIZE } from "@typeberry/lib/hash";
import { assertRunHasAcceptedImports, createRunSummary, recordValidationResult, validateResponse } from "./response.js";
import { Stats } from "./stats.js";

const { ErrorMessage, MessageType } = fuzz_proto.v1;

const stateRootMsg: fuzz_proto.v1.MessageData = {
  type: MessageType.StateRoot,
  value: Bytes.zero(HASH_SIZE).asOpaque(),
};

const stateMsg: fuzz_proto.v1.MessageData = {
  type: MessageType.State,
  value: [],
};

const errorMsg = (message: string): fuzz_proto.v1.MessageData => ({
  type: MessageType.Error,
  value: ErrorMessage.create({ message }),
});

describe("validateResponse", () => {
  it("accepts StateRoot for Initialize", () => {
    const res = validateResponse(MessageType.Initialize, stateRootMsg, false);
    assert.deepEqual(res, { ok: true, kind: "initialize" });
  });

  it("rejects Error for Initialize even when allowErrors is true", () => {
    const res = validateResponse(MessageType.Initialize, errorMsg("init failed"), true);
    assert.equal(res.ok, false);
    assert.match(res.reason, /Initialize rejected: init failed/);
  });

  it("rejects unexpected response type for Initialize", () => {
    const res = validateResponse(MessageType.Initialize, stateMsg, true);
    assert.equal(res.ok, false);
    assert.match(res.reason, /Unexpected response State for Initialize/);
  });

  it("accepts StateRoot for ImportBlock", () => {
    const res = validateResponse(MessageType.ImportBlock, stateRootMsg, false);
    assert.deepEqual(res, { ok: true, kind: "import_accepted" });
  });

  it("rejects Error for ImportBlock when allowErrors is false", () => {
    const res = validateResponse(MessageType.ImportBlock, errorMsg("invalid block"), false);
    assert.equal(res.ok, false);
    assert.match(res.reason, /ImportBlock rejected: invalid block/);
  });

  it("allows Error for ImportBlock when allowErrors is true", () => {
    const res = validateResponse(MessageType.ImportBlock, errorMsg("invalid block"), true);
    assert.deepEqual(res, { ok: true, kind: "import_rejected" });
  });

  it("rejects unexpected response type for ImportBlock", () => {
    const res = validateResponse(MessageType.ImportBlock, stateMsg, true);
    assert.equal(res.ok, false);
    assert.match(res.reason, /Unexpected response State for ImportBlock/);
  });

  it("accepts State for GetState and rejects Error", () => {
    assert.deepEqual(validateResponse(MessageType.GetState, stateMsg, false), { ok: true, kind: "get_state" });
    const errRes = validateResponse(MessageType.GetState, errorMsg("missing state"), true);
    assert.equal(errRes.ok, false);
    assert.match(errRes.reason, /GetState rejected: missing state/);
  });
});

describe("assertRunHasAcceptedImports", () => {
  it("passes when no ImportBlock messages were sent", () => {
    const summary = createRunSummary();
    assert.doesNotThrow(() => assertRunHasAcceptedImports(summary));
  });

  it("passes when at least one ImportBlock was accepted", () => {
    const summary = createRunSummary();
    recordValidationResult(summary, { ok: true, kind: "import_rejected" });
    recordValidationResult(summary, { ok: true, kind: "import_accepted" });
    assert.equal(summary.importTotal, 2);
    assert.equal(summary.importAccepted, 1);
    assert.equal(summary.importRejected, 1);
    assert.doesNotThrow(() => assertRunHasAcceptedImports(summary));
  });

  it("throws when all ImportBlock messages were rejected", () => {
    const summary = createRunSummary();
    recordValidationResult(summary, { ok: true, kind: "import_rejected" });
    recordValidationResult(summary, { ok: true, kind: "import_rejected" });
    assert.throws(() => assertRunHasAcceptedImports(summary), /All 2 ImportBlock request\(s\) were rejected/);
  });
});

describe("Stats", () => {
  it("excludes genesis import and formats a 20-column CSV row", () => {
    const stats = Stats.new("@typeberry/jam@0.11.0");
    stats.record("/app/data/00000000.bin", 999_999n);
    assert.equal(stats.hasAggregatedStats(), false);

    stats.record("/app/data/00000001.bin", 1_000_000n);
    stats.record("/app/data/00000002.bin", 3_000_000n);
    assert.equal(stats.hasAggregatedStats(), true);

    const row = stats.aggregateToCsvRow();
    const cols = row.split(",");
    assert.equal(cols.length, 20);
    assert.equal(cols[0], "@typeberry/jam@0.11.0");
    assert.equal(cols[2], "2");
    assert.equal(cols[3], "4000000");
    assert.equal(cols[4], "2000000");
    assert.equal(cols[6], "1000000");
    assert.equal(cols[7], "3000000");
  });
});
