jest.mock("expo-file-system", () => ({
  File: class {},
  Directory: class {},
  Paths: { document: "/tmp" },
}));

jest.mock("expo-file-system/legacy", () => ({
  createDownloadResumable: jest.fn(),
}));

import { isLiteRTFileSizeValid } from "../modelDownloader";

describe("modelDownloader LiteRT validation", () => {
  it("rejects unknown file sizes", () => {
    expect(isLiteRTFileSizeValid(undefined)).toBe(false);
    expect(isLiteRTFileSizeValid(null)).toBe(false);
  });

  it("rejects partial/stub LiteRT downloads", () => {
    expect(isLiteRTFileSizeValid(10 * 1024 * 1024)).toBe(false);
    expect(isLiteRTFileSizeValid(99 * 1024 * 1024)).toBe(false);
  });

  it("accepts sufficiently large LiteRT files", () => {
    expect(isLiteRTFileSizeValid(100 * 1024 * 1024)).toBe(true);
    expect(isLiteRTFileSizeValid(1500 * 1024 * 1024)).toBe(true);
  });
});
