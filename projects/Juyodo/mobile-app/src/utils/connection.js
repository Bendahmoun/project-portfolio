export function normalizeServerUrl(value) {
  const raw = String(value ?? "")
    .trim()
    .replace(/\/$/, "");
  if (!raw) throw new Error("Enter the laptop server URL.");
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Use a URL such as http://192.168.1.20:8787");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("The URL must begin with http:// or https://");
  if (!url.port) throw new Error("Include the port, normally :8787");
  return url.toString().replace(/\/$/, "");
}

export function isPrivateNetworkHost(value) {
  let hostname;
  try {
    hostname = new URL(value).hostname;
  } catch {
    return false;
  }
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.startsWith("192.168.") ||
    hostname.startsWith("10.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  );
}
