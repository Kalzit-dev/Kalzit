import { describe, expect, it } from "vitest";
import { ApiError } from "./client";
import { BUSY_RETRY, shouldRetryMutation, shouldRetryQuery } from "./retry";

describe("retries of data source queries", () => {
  const busy = new ApiError("busy", 503, "busy", undefined, { error: { code: "busy" } }, 2000);
  it("tries again on Kalzit's own busy answer, after its Retry-After", () => {
    expect(BUSY_RETRY.retry(0, busy)).toBe(true);
    expect(BUSY_RETRY.retryDelay(1, busy)).toBe(2000);
    expect(BUSY_RETRY.retry(2, busy)).toBe(false);
  });

  it.each(["query.queued", "query.queued_server", "query.queued_shared"])(
    "does not queue again by itself when no slot was free in time (%s)",
    (reason) => {
      const body = {
        error: { code: "busy", message: "waited", reason, params: { seconds: "30" } },
      };
      const waited = new ApiError("busy", 503, "waited", undefined, body, 1000);
      expect(BUSY_RETRY.retry(0, waited)).toBe(false);
      expect(shouldRetryQuery(0, waited)).toBe(false);
      expect(shouldRetryMutation(0, waited)).toBe(false);
    },
  );

  it("does not ask a failing source again, nor repeat a bare 503", () => {
    const bare = new ApiError("busy", 503, "Service Unavailable", undefined, "<html>");
    expect(BUSY_RETRY.retry(0, bare)).toBe(false);
    expect(BUSY_RETRY.retry(0, new ApiError("internal", 500, "boom"))).toBe(false);
    expect(BUSY_RETRY.retry(0, new ApiError("datasource_error", 422, "down"))).toBe(false);
    expect(BUSY_RETRY.retry(0, new ApiError("network", 0, "offline"))).toBe(false);
  });
});
