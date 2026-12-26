import * as fuzz_proto from "@typeberry/lib/fuzz-proto";

const { MessageType } = fuzz_proto.v1;

export type ResponseValidationResult =
  | { ok: true; kind: "initialize" | "import_accepted" | "import_rejected" | "get_state" | "other" }
  | { ok: false; reason: string };

export interface RunSummary {
  importTotal: number;
  importAccepted: number;
  importRejected: number;
}

export function createRunSummary(): RunSummary {
  return {
    importTotal: 0,
    importAccepted: 0,
    importRejected: 0,
  };
}

export function recordValidationResult(summary: RunSummary, result: ResponseValidationResult): void {
  if (!result.ok) {
    return;
  }
  if (result.kind === "import_accepted") {
    summary.importTotal += 1;
    summary.importAccepted += 1;
  } else if (result.kind === "import_rejected") {
    summary.importTotal += 1;
    summary.importRejected += 1;
  }
}

export function assertRunHasAcceptedImports(summary: RunSummary): void {
  if (summary.importTotal > 0 && summary.importAccepted === 0) {
    throw new Error(`All ${summary.importTotal} ImportBlock request(s) were rejected`);
  }
}

function formatErrorMessage(response: fuzz_proto.v1.MessageData): string {
  if (response.type === MessageType.Error) {
    return response.value.message;
  }
  return `${response.value}`;
}

function responseTypeName(type: fuzz_proto.v1.MessageType): string {
  return MessageType[type] ?? `Unknown(${type})`;
}

export function validateResponse(
  requestType: fuzz_proto.v1.MessageType,
  response: fuzz_proto.v1.MessageData,
  allowErrors: boolean,
): ResponseValidationResult {
  switch (requestType) {
    case MessageType.Initialize: {
      if (response.type === MessageType.StateRoot) {
        return { ok: true, kind: "initialize" };
      }
      if (response.type === MessageType.Error) {
        return { ok: false, reason: `Initialize rejected: ${formatErrorMessage(response)}` };
      }
      return {
        ok: false,
        reason: `Unexpected response ${responseTypeName(response.type)} for Initialize`,
      };
    }

    case MessageType.ImportBlock: {
      if (response.type === MessageType.StateRoot) {
        return { ok: true, kind: "import_accepted" };
      }
      if (response.type === MessageType.Error) {
        if (allowErrors) {
          return { ok: true, kind: "import_rejected" };
        }
        return { ok: false, reason: `ImportBlock rejected: ${formatErrorMessage(response)}` };
      }
      return {
        ok: false,
        reason: `Unexpected response ${responseTypeName(response.type)} for ImportBlock`,
      };
    }

    case MessageType.GetState: {
      if (response.type === MessageType.State) {
        return { ok: true, kind: "get_state" };
      }
      if (response.type === MessageType.Error) {
        return { ok: false, reason: `GetState rejected: ${formatErrorMessage(response)}` };
      }
      return {
        ok: false,
        reason: `Unexpected response ${responseTypeName(response.type)} for GetState`,
      };
    }

    default: {
      if (response.type === MessageType.Error) {
        return {
          ok: false,
          reason: `${responseTypeName(requestType)} rejected: ${formatErrorMessage(response)}`,
        };
      }
      return { ok: true, kind: "other" };
    }
  }
}
