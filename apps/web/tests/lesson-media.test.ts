import { describe, expect, it } from "vitest";
import { begun, EmbedMedia } from "../src/features/site/kit/lesson-media";

// A lesson's YouTube or Vimeo video before it's pressed (PRD 128): where
// its player is opened, and what the lesson player hears on the block.
describe("a lesson's YouTube or Vimeo video", () => {
  it("opens at its link's own start unless the lesson player picks one", () => {
    const opened: number[] = [];
    const linked = new EmbedMedia("youtube", (at) => opened.push(at), 30);
    expect(linked.currentTime).toBe(30);
    expect(begun(linked)).toBe(false);
    void linked.play();
    // A chapter at 0:00 pressed first starts it at the beginning.
    const chapter = new EmbedMedia("youtube", (at) => opened.push(at), 30);
    chapter.currentTime = 0;
    void chapter.play();
    const plain = new EmbedMedia("vimeo", (at) => opened.push(at));
    plain.currentTime = 135.6;
    void plain.play();
    expect(opened).toEqual([30, 0, 135]);
  });

  it("tells its block it's loading, so the lesson player can seek it first", () => {
    const node = document.createElement("div");
    const heard: string[] = [];
    node.addEventListener("loadedmetadata", (event) => {
      expect((event as CustomEvent).detail).toBe(media);
      heard.push(event.type);
      media.currentTime = 300;
    });
    const opened: number[] = [];
    const media = new EmbedMedia("youtube", (at) => opened.push(at));
    media.node = node;
    void media.play();
    expect(heard).toEqual(["loadedmetadata"]);
    expect(opened).toEqual([300]);
  });
});
