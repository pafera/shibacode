import { describe, it, expect } from "vitest";
import { parseShibaArg, coatFor, shibaAck } from "./shiba";

describe("parseShibaArg", () => {
  it("accepts numbers, letters, and off/0", () => {
    expect(parseShibaArg("1")).toBe("a");
    expect(parseShibaArg("a")).toBe("a");
    expect(parseShibaArg("A")).toBe("a");
    expect(parseShibaArg("4")).toBe("d");
    expect(parseShibaArg(" D ")).toBe("d");
    expect(parseShibaArg("off")).toBe("off");
    expect(parseShibaArg("OFF")).toBe("off");
    expect(parseShibaArg("0")).toBe("off");
  });

  it("rejects anything else", () => {
    expect(parseShibaArg("5")).toBeNull();
    expect(parseShibaArg("e")).toBeNull();
    expect(parseShibaArg("orange")).toBeNull();
    expect(parseShibaArg("")).toBeNull();
  });
});

describe("coatFor", () => {
  it("maps each design key to its coat", () => {
    expect(coatFor("a")).toBe("black");
    expect(coatFor("b")).toBe("white");
    expect(coatFor("c")).toBe("orange");
    expect(coatFor("d")).toBe("sesame");
  });

  it("hides the head on off and falls back to orange on junk", () => {
    expect(coatFor("off")).toBeNull();
    expect(coatFor("zzz")).toBe("orange");
  });
});

describe("shibaAck", () => {
  it("formats the confirmation line", () => {
    expect(shibaAck("a")).toBe("shiba: 1 (Black)");
    expect(shibaAck("c")).toBe("shiba: 3 (Orange)");
    expect(shibaAck("off")).toBe("shiba: off");
  });
});
