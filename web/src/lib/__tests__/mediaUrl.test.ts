import { describe, expect, it } from "vitest";
import { API_URL, mediaUrl } from "../api";

describe("mediaUrl", () => {
  it("keeps the version of a regenerated audio file", () => {
    expect(mediaUrl("/audio/BF5401.mp3?v=3f2a9c0b1d4e", "api")).toBe(`${API_URL}/audio/BF5401.mp3?v=3f2a9c0b1d4e`);
  });

  it("leaves demo files and absolute URLs as they are", () => {
    expect(mediaUrl("/audio/BF5401.mp3", "demo")).toBe("/audio/BF5401.mp3");
    expect(mediaUrl("https://exemple.org/a.mp3?v=1", "api")).toBe("https://exemple.org/a.mp3?v=1");
  });
});
