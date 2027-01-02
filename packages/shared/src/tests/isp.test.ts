// Author: Brijesh Dave <https://github.com/brijeshdave>
// What a monitoring tool may send, and what is made of it.
import { describe, expect, it } from "vitest";

import { parseSignal, updateOutageSchema } from "@/entities/isp.js";

const kuma = (status: number, over: object = {}) => ({
  heartbeat: { status, time: "2026-12-24 05:00:00.250", msg: "timeout", monitorID: 10, ...over },
  monitor: { id: 10, name: "RS Kos Ishan" },
  msg: "[RS Kos Ishan] [Down] timeout",
});

describe("parseSignal", () => {
  it("reads Uptime Kuma, whose times are UTC without saying so", () => {
    expect(parseSignal(kuma(0))).toEqual({
      kind: "signal",
      state: "down",
      at: new Date("2026-12-24T05:00:00.250Z"),
      message: "timeout",
      monitorId: "10",
      monitorName: "RS Kos Ishan",
    });
    expect(parseSignal(kuma(1))).toMatchObject({ state: "up" });
  });

  it("takes no notice of a retry, maintenance, or the test button", () => {
    expect(parseSignal(kuma(2)).kind).toBe("ignored");
    expect(parseSignal(kuma(3)).kind).toBe("ignored");
    expect(parseSignal({ heartbeat: null, monitor: null, msg: "Testing" }).kind).toBe("ignored");
    expect(parseSignal({ status: "test" }).kind).toBe("ignored");
  });

  it("reads the plain shape in the words tools use", () => {
    expect(parseSignal({ status: "Offline" })).toMatchObject({ state: "down", at: null });
    expect(parseSignal({ state: 1 })).toMatchObject({ state: "up" });
    expect(parseSignal('{"status":"up"}')).toMatchObject({ state: "up" });
    expect(parseSignal("down")).toMatchObject({ state: "down" });
    expect(parseSignal({ status: "down", time: "2026-12-24T10:30:00+05:30" })).toMatchObject({
      at: new Date("2026-12-24T05:00:00Z"),
    });
    expect(parseSignal({ status: "down", time: 1_798_088_400 })).toMatchObject({
      at: new Date(1_798_088_400_000),
    });
  });

  it("refuses to guess", () => {
    for (const body of [undefined, null, 5, {}, { status: "maybe" }]) {
      expect(parseSignal(body).kind).toBe("invalid");
    }
    expect(parseSignal({ status: "down", time: "yesterday" }).kind).toBe("invalid");
  });
});

it("asks when an SR was raised", () => {
  const base = { cause: null, srStatus: "raised" as const };
  expect(updateOutageSchema.safeParse(base).error?.issues[0]?.path).toEqual(["srRaisedAt"]);
  expect(
    updateOutageSchema.safeParse({ ...base, srRaisedAt: "2026-12-24T05:00:00Z" }).success,
  ).toBe(true);
});
