import { describe, expect, it } from "vitest";
import { createPublicFetch, publicLookup } from "./public-fetch.js";

const addresses: Record<string, string[]> = {
  "menu.example.com": ["93.184.216.34"],
  "intranet.example.com": ["10.0.0.7"],
  "metadata.example.com": ["169.254.169.254"],
};

function publicFetch(pages: Record<string, Response>) {
  const requested: string[] = [];
  const fetchPage = createPublicFetch(
    async (input) => {
      const url = String(input);
      requested.push(url);
      return pages[url]?.clone() ?? new Response("Not found", { status: 404 });
    },
    async (hostname) => addresses[hostname] ?? [],
  );
  return { fetchPage, requested };
}

function pdf(size: number, contentType = "application/pdf") {
  return new Response(new Uint8Array(size), { headers: { "content-type": contentType } });
}

describe("createPublicFetch", () => {
  it("fetches a page on a public address and keeps its final URL", async () => {
    const { fetchPage } = publicFetch({ "https://menu.example.com/": new Response("<p>menu</p>") });

    const response = await fetchPage("https://menu.example.com/");

    expect(await response.text()).toBe("<p>menu</p>");
    expect(response.url).toBe("https://menu.example.com/");
  });

  it.each([
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://10.1.2.3/admin",
    "http://intranet.example.com/",
    "http://metadata.example.com/latest/meta-data/",
    "file:///etc/passwd",
  ])("refuses %s", async (url) => {
    const { fetchPage, requested } = publicFetch({});

    await expect(fetchPage(url)).rejects.toThrow(/not a public/);
    expect(requested).toEqual([]);
  });

  it("refuses a redirect to a private address", async () => {
    const { fetchPage, requested } = publicFetch({
      "https://menu.example.com/go": new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      }),
    });

    await expect(fetchPage("https://menu.example.com/go")).rejects.toThrow(/not a public/);
    expect(requested).toEqual(["https://menu.example.com/go"]);
  });

  it("follows a redirect to a public page", async () => {
    const { fetchPage } = publicFetch({
      "https://menu.example.com/go": new Response(null, {
        status: 301,
        headers: { location: "/menu" },
      }),
      "https://menu.example.com/menu": new Response("<p>menu</p>"),
    });

    const response = await fetchPage("https://menu.example.com/go");

    expect(response.url).toBe("https://menu.example.com/menu");
    expect(await response.text()).toBe("<p>menu</p>");
  });

  it("refuses a page bigger than 5 MB", async () => {
    const { fetchPage } = publicFetch({
      "https://menu.example.com/": new Response("x".repeat(5_000_001)),
    });

    await expect(fetchPage("https://menu.example.com/")).rejects.toThrow(/too big/);
  });

  it("lets a PDF menu of up to 20 MB through, but no bigger", async () => {
    const { fetchPage } = publicFetch({
      "https://menu.example.com/menu.pdf": pdf(11_000_000),
      "https://menu.example.com/huge.pdf": pdf(20_000_001),
    });

    const response = await fetchPage("https://menu.example.com/menu.pdf");

    expect((await response.arrayBuffer()).byteLength).toBe(11_000_000);
    await expect(fetchPage("https://menu.example.com/huge.pdf")).rejects.toThrow(/too big/);
  });

  it("lets a big file ending in .pdf through when its host calls it just bytes", async () => {
    const { fetchPage } = publicFetch({
      "https://menu.example.com/menu.pdf": pdf(11_000_000, "application/octet-stream"),
      "https://menu.example.com/menu.bin": pdf(11_000_000, "application/octet-stream"),
    });

    const response = await fetchPage("https://menu.example.com/menu.pdf");

    expect((await response.arrayBuffer()).byteLength).toBe(11_000_000);
    await expect(fetchPage("https://menu.example.com/menu.bin")).rejects.toThrow(/too big/);
  });

  it("refuses to connect to a host name that resolves to a private address", async () => {
    const error = await new Promise<Error | null>((resolve) => {
      publicLookup("localhost", {}, (lookupError) => resolve(lookupError));
    });

    expect(error?.message).toMatch(/not a public/);
  });
});
