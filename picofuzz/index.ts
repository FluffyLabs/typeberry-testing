#!/usr/bin/env node

import fs from "node:fs";
import { Decoder, Encoder } from "@typeberry/lib/codec";
import { type ChainSpec, fullChainSpec, tinyChainSpec } from "@typeberry/lib/config";
import * as fuzz_proto from "@typeberry/lib/fuzz-proto";
import { tryAsU8, tryAsU32 } from "@typeberry/lib/numbers";
import { CURRENT_VERSION } from "@typeberry/lib/utils";
import { parseArgs } from "./args.js";
import { getBinFiles, processFile } from "./files.js";
import packageJson from "./package.json" with { type: "json" };
import {
  assertRunHasAcceptedImports,
  createRunSummary,
  type RunSummary,
  recordValidationResult,
  validateResponse,
} from "./response.js";
import { Socket } from "./socket.js";
import { measureNs, Stats } from "./stats.js";
import { parseStfVector } from "./stf-trace.js";

const { PeerInfo, MessageType, Version, messageCodec } = fuzz_proto.v1;

const APP_NAME = "picofuzz";
const APP_VERSION = packageJson.version;
const GP_VERSION = CURRENT_VERSION;

main().catch((e) => {
  console.error(e);
  process.exit(-1);
});

async function main() {
  const args = parseArgs();
  const socket = await Socket.connect(args.socket);
  const spec = args.flavour === "tiny" ? tinyChainSpec : fullChainSpec;

  try {
    const binFiles = await getBinFiles(args.directory, args.ignore);
    console.log(`Found ${binFiles.length} .bin files`);

    const peerName = await sendHandshake(spec, socket);

    const stats = Stats.new(peerName);
    const summary = createRunSummary();

    if (args.mode === "jam-traces") {
      await handleJamTracesMode(spec, socket, stats, summary, binFiles, args.repeat, args.allowErrors);
    } else {
      await handleDefaultMode(spec, socket, stats, summary, binFiles, args.repeat, args.allowErrors);
    }

    assertRunHasAcceptedImports(summary);

    console.log("All files processed successfully");
    console.info(
      `ImportBlock summary: ${summary.importAccepted} accepted, ${summary.importRejected} rejected (total ${summary.importTotal})`,
    );
    console.info(`${stats}`);
    // writing stats to the output file
    if (args.output !== undefined && stats.hasAggregatedStats()) {
      fs.appendFileSync(args.output, `${stats.aggregateToCsvRow()}\n`);
    } else if (args.output !== undefined) {
      console.warn("Skipping CSV stats update: no aggregated samples collected");
    }
  } catch (error) {
    console.error("Error:", error);
    process.exit(1);
  } finally {
    socket.close();
  }
}

function decodeMessage(spec: ChainSpec, data: Buffer): fuzz_proto.v1.MessageData {
  const arr = new Uint8Array(data);
  return Decoder.decodeObject(messageCodec, arr, spec);
}

async function handleDefaultMode(
  spec: ChainSpec,
  socket: Socket,
  stats: Stats,
  summary: RunSummary,
  binFiles: string[],
  repeat: number,
  allowErrors: boolean,
) {
  for (let i = 0; i < repeat; i++) {
    for (const file of binFiles) {
      const success = await processFile(file, (filePath, fileData) => {
        return handleRequest(spec, socket, stats, summary, filePath, fileData, allowErrors);
      });

      if (!success) {
        console.error(`Stopping due to error with file: ${file}`);
        process.exit(1);
      }
    }
  }
}

async function handleJamTracesMode(
  spec: ChainSpec,
  socket: Socket,
  stats: Stats,
  summary: RunSummary,
  binFiles: string[],
  repeat: number,
  allowErrors: boolean,
) {
  for (let i = 0; i < repeat; i++) {
    for (let fileIndex = 0; fileIndex < binFiles.length; fileIndex++) {
      const file = binFiles[fileIndex];
      const isFirstFile = fileIndex === 0;

      const success = await processFile(file, async (filePath, fileData) => {
        const parsed = parseStfVector(new Uint8Array(fileData), spec);
        if (isFirstFile) {
          const init = await handleJamTracesRequest(spec, socket, stats, summary, filePath, parsed.init, allowErrors);
          const block = await handleJamTracesRequest(spec, socket, stats, summary, filePath, parsed.block, allowErrors);
          return init && block;
        }

        return handleJamTracesRequest(spec, socket, stats, summary, filePath, parsed.block, allowErrors);
      });

      if (!success) {
        console.error(`Stopping due to error with file: ${file}`);
        process.exit(1);
      }
    }
  }
}

async function sendHandshake(spec: ChainSpec, socket: Socket) {
  const msgIn: fuzz_proto.v1.MessageData = {
    type: MessageType.PeerInfo,
    value: PeerInfo.create({
      fuzzVersion: tryAsU8(1),
      features: tryAsU32(0),
      appVersion: Version.tryFromString(APP_VERSION),
      jamVersion: Version.tryFromString(GP_VERSION),
      name: APP_NAME,
    }),
  };
  const encoded = Encoder.encodeObject(messageCodec, msgIn, spec);
  const response = await socket.send(encoded.raw);
  const msgOut = decodeMessage(spec, response);
  if (msgOut.type !== MessageType.PeerInfo) {
    throw new Error(`Invalid handshake response: ${MessageType[msgOut.type]}`);
  }
  const peer = msgOut.value;
  const peerName = `${peer.name}@${peer.appVersion.major}.${peer.appVersion.minor}.${peer.appVersion.patch}`;
  console.info(`[${peerName}] <-> Handshake successful ${peer}`);

  return peerName;
}

async function handleRequest(
  spec: ChainSpec,
  socket: Socket,
  stats: Stats,
  summary: RunSummary,
  filePath: string,
  fileData: Buffer,
  allowErrors: boolean,
) {
  const msgIn = decodeMessage(spec, fileData);
  const valueTruncated = `${msgIn.value}`.substring(0, 4096);
  console.log(`[node] <-- ${MessageType[msgIn.type]} ${valueTruncated}`);

  let response: Buffer = Buffer.alloc(0);
  const tookNs = await measureNs(async () => {
    response = await socket.send(fileData);
  });

  const msgOut = decodeMessage(spec, response);
  console.log(`[node] --> ${MessageType[msgOut.type]} ${msgOut.value}, took: ${tookNs}`);

  const validation = validateResponse(msgIn.type, msgOut, allowErrors);
  if (!validation.ok) {
    console.error(`[node] Invalid response for ${filePath}: ${validation.reason}`);
    return false;
  }

  recordValidationResult(summary, validation);
  stats.record(filePath, tookNs);
  return true;
}

async function handleJamTracesRequest(
  spec: ChainSpec,
  socket: Socket,
  stats: Stats,
  summary: RunSummary,
  filePath: string,
  msgIn: fuzz_proto.v1.MessageData,
  allowErrors: boolean,
) {
  const encoded = Encoder.encodeObject(messageCodec, msgIn, spec);
  console.log(`[node] <-- ${MessageType[msgIn.type]} ${msgIn.value}`);

  let response: Buffer = Buffer.alloc(0);
  const tookNs = await measureNs(async () => {
    response = await socket.send(encoded.raw);
  });

  const msgOut = decodeMessage(spec, response);
  console.log(`[node] --> ${MessageType[msgOut.type]} ${msgOut.value}, took: ${tookNs}`);

  const validation = validateResponse(msgIn.type, msgOut, allowErrors);
  if (!validation.ok) {
    console.error(`[node] Invalid response for ${filePath}: ${validation.reason}`);
    return false;
  }

  recordValidationResult(summary, validation);
  stats.record(filePath, tookNs);
  return true;
}
