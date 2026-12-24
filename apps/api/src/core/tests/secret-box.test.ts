// Author: Brijesh Dave <https://github.com/brijeshdave>
import { describe, expect, it } from "vitest";

import { openSecret, sealSecret } from "@/core/secret-box.js";

describe("secret box", () => {
  it("gives back what was sealed, and never the same bytes twice", () => {
    const first = sealSecret("a", "tökén-123");
    expect(openSecret("a", first)).toBe("tökén-123");
    expect(first).not.toContain("123");
    expect(sealSecret("a", "tökén-123")).not.toBe(first);
  });

  it("opens nothing for another purpose, or once altered", () => {
    const sealed = sealSecret("a", "secret");
    expect(openSecret("b", sealed)).toBeNull();
    const parts = sealed.split(".");
    parts[3] = Buffer.from("forged").toString("base64url");
    expect(openSecret("a", parts.join("."))).toBeNull();
    expect(openSecret("a", "not sealed at all")).toBeNull();
  });
});
