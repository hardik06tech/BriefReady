import type {
  AnalysisResult,
  AnalyzeRequest,
  ApiErrorEnvelope,
} from "./truthEngineTypes";

const DEFAULT_API_BASE_URL = "http://localhost:8000";
const REQUEST_TIMEOUT_MS = 160_000;

export class TruthEngineApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;
  readonly requestId: string | null;

  constructor(params: {
    code: string;
    message: string;
    status: number;
    retryable: boolean;
    requestId?: string | null;
  }) {
    super(params.message);
    this.name = "TruthEngineApiError";
    this.code = params.code;
    this.status = params.status;
    this.retryable = params.retryable;
    this.requestId = params.requestId ?? null;
  }
}

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const base = configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL;
  return base.replace(/\/+$/, "");
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (!value || typeof value !== "object") return false;
  const err = (value as Record<string, unknown>).error;
  if (!err || typeof err !== "object") return false;
  const e = err as Record<string, unknown>;
  return typeof e.code === "string" && typeof e.message === "string";
}

export async function analyzeBrief(
  request: AnalyzeRequest,
  externalSignal?: AbortSignal
): Promise<AnalysisResult> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    const response = await fetch(`${getApiBaseUrl()}/v1/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      if (isErrorEnvelope(payload)) {
        throw new TruthEngineApiError({
          code: payload.error.code,
          message: payload.error.message,
          status: response.status,
          retryable: Boolean(payload.error.retryable),
          requestId: payload.error.request_id,
        });
      }
      throw new TruthEngineApiError({
        code: "HTTP_ERROR",
        message: `Backend returned HTTP ${response.status}.`,
        status: response.status,
        retryable: response.status >= 500 || response.status === 429,
      });
    }

    if (!payload || typeof payload !== "object" || !Array.isArray((payload as AnalysisResult).segments)) {
      throw new TruthEngineApiError({
        code: "INVALID_RESPONSE",
        message: "Received an unexpected response format from the server.",
        status: response.status,
        retryable: false,
      });
    }

    return payload as AnalysisResult;
  } catch (err) {
    if (err instanceof TruthEngineApiError) {
      throw err;
    }
    if (timedOut) {
      throw new TruthEngineApiError({
        code: "CLIENT_TIMEOUT",
        message: "The request timed out before the server responded. Please retry.",
        status: 504,
        retryable: true,
      });
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new TruthEngineApiError({
      code: "NETWORK_ERROR",
      message: `Unable to reach the BriefReady API at ${getApiBaseUrl()}. Make sure the backend is running.`,
      status: 0,
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}
