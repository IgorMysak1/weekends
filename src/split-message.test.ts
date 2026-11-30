import { describe, expect, it } from "vitest";
import { splitMessage } from "./split-message.js";

describe("splitMessage", () => {
  it("keeps a short message whole", () => {
    expect(splitMessage("🥇 <b>Pad thai</b>", 4096)).toEqual(["🥇 <b>Pad thai</b>"]);
  });

  it("splits between paragraphs, packing as many as fit into each message", () => {
    const text = ["aaaa", "bbbb", "cccc"].join("\n\n");

    expect(splitMessage(text, 10)).toEqual(["aaaa\n\nbbbb", "cccc"]);
  });

  it("splits a paragraph that is too long between its lines", () => {
    const text = ["aaaa\nbbbb\ncccc", "dd"].join("\n\n");

    expect(splitMessage(text, 9)).toEqual(["aaaa\nbbbb", "cccc\n\ndd"]);
  });

  it("cuts a single line that is too long", () => {
    expect(splitMessage("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
  });

  it("never splits inside a collapsed block", () => {
    const quote = "<blockquote expandable>aaaa\n\nbbbb</blockquote>";
    const text = ["cccc", quote].join("\n\n");

    expect(splitMessage(text, 52)).toEqual([text]);
    expect(splitMessage(text, 50)).toEqual(["cccc", quote]);
  });
});
