import { lookup as lookupCallback } from "node:dns";
import { lookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

const MAX_REDIRECTS = 5;
const MAX_PAGE_BYTES = 5_000_000;
const MAX_PDF_BYTES = 20_000_000;
const PDF_TYPE = "application/pdf";

export function isPdf(contentType: string, url: string): boolean {
  if (contentType.startsWith(PDF_TYPE)) return true;
  return (
    contentType.includes("octet-stream") && new URL(url).pathname.toLowerCase().endsWith(".pdf")
  );
}

type FetchPage = typeof fetch;
export type LookupAddresses = (hostname: string) => Promise<string[]>;

const PRIVATE_RANGES = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  PRIVATE_RANGES.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 127],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  PRIVATE_RANGES.addSubnet(network, prefix, "ipv6");
}

export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookupCallback(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, "", 0);
      return;
    }
    const [first] = addresses;
    if (!first || addresses.some(({ address }) => isPrivate(address))) {
      callback(new Error(`${hostname} is not a public web address`), "", 0);
      return;
    }
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  });
};

const publicAgent = new Agent({ connect: { lookup: publicLookup } });

const pinnedFetch: FetchPage = async (input, init) =>
  (await undiciFetch(String(input), {
    ...(init as Parameters<typeof undiciFetch>[1]),
    dispatcher: publicAgent,
  })) as unknown as Response;

export function createPublicFetch(
  fetchPage: FetchPage = pinnedFetch,
  lookupAddresses: LookupAddresses = lookupAll,
): FetchPage {
  return async (input, init) => {
    let url = new URL(input instanceof Request ? input.url : String(input));
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      await assertPublic(url, lookupAddresses);
      const response = await fetchPage(url.href, { ...init, redirect: "manual" });
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        url = new URL(location, url);
        continue;
      }
      return limited(response, url.href);
    }
    throw new Error(`Too many redirects from ${String(input)}`);
  };
}

async function assertPublic(url: URL, lookupAddresses: LookupAddresses): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname) ? [hostname] : await lookupAddresses(hostname);
  const isPublic =
    (url.protocol === "https:" || url.protocol === "http:") &&
    addresses.length > 0 &&
    addresses.every((address) => !isPrivate(address));
  if (!isPublic) throw new Error(`${url.href} is not a public web page`);
}

function isPrivate(address: string): boolean {
  const mappedIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mappedIpv4) return PRIVATE_RANGES.check(mappedIpv4, "ipv4");
  return PRIVATE_RANGES.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

async function limited(response: Response, url: string): Promise<Response> {
  const contentType = response.headers.get("content-type") ?? "";
  const maxBytes = isPdf(contentType, url) ? MAX_PDF_BYTES : MAX_PAGE_BYTES;
  const declared = Number(response.headers.get("content-length"));
  if (declared > maxBytes) throw new Error(`${url} is too big`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  for (let read = await reader?.read(); read && !read.done; read = await reader?.read()) {
    const { value } = read;
    size += value.byteLength;
    if (size > maxBytes) {
      reader?.cancel().catch(() => {});
      throw new Error(`${url} is too big`);
    }
    chunks.push(value);
  }
  const page = new Response(Buffer.concat(chunks), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  Object.defineProperty(page, "url", { value: url });
  return page;
}

async function lookupAll(hostname: string): Promise<string[]> {
  const results = await lookup(hostname, { all: true });
  return results.map((result) => result.address);
}
