import test from "node:test";
import assert from "node:assert/strict";
import {
  isPrivateNetworkHost,
  normalizeServerUrl,
} from "../src/utils/connection.js";

test("server URL is normalized without a trailing slash", () => {
  assert.equal(
    normalizeServerUrl(" http://192.168.1.20:8787/ "),
    "http://192.168.1.20:8787",
  );
});

test("server URL requires a port", () => {
  assert.throws(() => normalizeServerUrl("http://192.168.1.20"), /port/);
});

test("private network ranges are recognized", () => {
  assert.equal(isPrivateNetworkHost("http://192.168.1.20:8787"), true);
  assert.equal(isPrivateNetworkHost("http://10.0.0.5:8787"), true);
  assert.equal(isPrivateNetworkHost("https://example.com:8787"), false);
});
