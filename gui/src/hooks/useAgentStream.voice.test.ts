import { liveReducer, emptyLive } from "./useAgentStream";

describe("liveReducer voice events", () => {
  it("records the in-progress interim caption", () => {
    const s = liveReducer(emptyLive(), { kind: "voice_interim", text: "hel" });
    expect(s.voiceInterim).toBe("hel");
  });

  it("records the latest mic level", () => {
    const s = liveReducer(emptyLive(), { kind: "voice_level", level: 0.42 });
    expect(s.voiceLevel).toBeCloseTo(0.42);
  });

  it("edge-triggers a submit result and clears the live caption", () => {
    let s = liveReducer(emptyLive(), { kind: "voice_interim", text: "go agent" });
    s = liveReducer(s, { kind: "voice_submitted", text: "go agent" });
    expect(s.voiceResult).toEqual({ text: "go agent", submit: true });
    expect(s.voiceResultTick).toBe(1);
    expect(s.voiceInterim).toBeNull();
    expect(s.voiceLevel).toBe(0);
  });

  it("edge-triggers a transcribed (insert) result with submit=false", () => {
    const s = liveReducer(emptyLive(), { kind: "voice_transcribed", text: "draft this" });
    expect(s.voiceResult).toEqual({ text: "draft this", submit: false });
    expect(s.voiceResultTick).toBe(1);
  });

  it("captures model-download progress numbers", () => {
    const s = liveReducer(emptyLive(), {
      kind: "voice_model_download",
      phase: "progress",
      downloaded: 10,
      total: 40,
    });
    expect(s.voiceDownload).toEqual({ phase: "progress", downloaded: 10, total: 40, error: undefined });
  });

  it("carries the install offer's text", () => {
    const s = liveReducer(emptyLive(), { kind: "voice_model_download", phase: "offer", error: "download?" });
    expect(s.voiceDownload).toEqual({ phase: "offer", downloaded: undefined, total: undefined, error: "download?" });
  });

  it("edge-triggers hands-free exit and clears the live caption", () => {
    let s = liveReducer(emptyLive(), { kind: "voice_interim", text: "hey shiba" });
    s = liveReducer(s, { kind: "hands_free_exited" });
    expect(s.handsFreeExitedTick).toBe(1);
    expect(s.voiceInterim).toBeNull();
    expect(s.voiceLevel).toBe(0);
  });
});
