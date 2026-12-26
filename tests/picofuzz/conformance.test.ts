import { runPicofuzzTest } from "./common.js";

const EXAMPLES_DIR = "picofuzz-conformance-data/picofuzz-data";
// NOTE [ToDr] conformance test vectors don't have a valid genesis header, so we need to fake it from ancestry
// data.
runPicofuzzTest("conformance", EXAMPLES_DIR, {
  initGenesisFromAncestry: true,
  repeat: 1,
  noLogs: true,
  ignore: [],
  highMemory: true,
  inMemory: true,
  // Conformance traces include ~380 intentionally invalid blocks that must be
  // rejected with Error (Initialize errors and all-rejected runs still fail).
  allowErrors: true,
  timeoutMs: 45 * 60 * 1000,
});
