import { describe, it, expect } from "vitest";
import { allow, clientKey, hashKey } from "./guard";

describe("clientKey", () => {
  it("keeps IPv4 as it is and has no key without an IP", () => {
    expect(clientKey("203.0.113.7")).toBe("203.0.113.7");
    expect(clientKey(null)).toBeNull();
    expect(clientKey("")).toBeNull();
  });

  it("groups IPv6 addresses by their /64", () => {
    const a = clientKey("2001:db8:abcd:12::1");
    expect(a).toBe("2001:db8:abcd:12::/64");
    expect(clientKey("2001:0db8:abcd:0012:ffff:1:2:3")).toBe(a);
    expect(clientKey("2001:db8:abcd:13::1")).not.toBe(a);
    expect(clientKey("::1")).toBe("0:0:0:0::/64");
  });
});

describe("allow", () => {
  const limiter = (success: boolean) => ({ limit: async () => ({ success }) });

  it("asks the limiter when there's a client", async () => {
    expect(await allow(limiter(true), "1.2.3.4")).toBe(true);
    expect(await allow(limiter(false), "1.2.3.4")).toBe(false);
  });

  it("lets local requests through", async () => {
    expect(await allow(limiter(false), null)).toBe(true);
    expect(await allow(undefined, "1.2.3.4")).toBe(true);
  });
});

describe("hashKey", () => {
  it("is stable and doesn't contain the address", async () => {
    const h = await hashKey("203.0.113.7");
    expect(h).toMatch(/^[0-9a-f]{24}$/);
    expect(await hashKey("203.0.113.7")).toBe(h);
    expect(await hashKey("203.0.113.8")).not.toBe(h);
  });
});
