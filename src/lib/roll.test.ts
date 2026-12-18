import { describe, expect, it } from "vitest";

import { pickRoll } from "./roll";

const posts = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("pickRoll", () => {
  it("returns nothing for an empty wall", () => {
    expect(pickRoll([], null, () => 0.5)).toBeNull();
  });

  it("maps the roll onto the list", () => {
    expect(pickRoll(posts, null, () => 0)).toEqual({ pick: posts[0], index: 0 });
    expect(pickRoll(posts, null, () => 0.5)).toEqual({ pick: posts[1], index: 1 });
    expect(pickRoll(posts, null, () => 0.999999)).toEqual({ pick: posts[2], index: 2 });
  });

  it("steps off the post that is already lit", () => {
    expect(pickRoll(posts, "a", () => 0)).toEqual({ pick: posts[1], index: 1 });
    expect(pickRoll(posts, "c", () => 0.999999)).toEqual({ pick: posts[0], index: 0 });
  });

  it("keeps the only post when there is no other to land on", () => {
    expect(pickRoll([posts[0]!], "a", () => 0.4)).toEqual({ pick: posts[0], index: 0 });
  });

  it("clamps a wild random number instead of falling off the list", () => {
    expect(pickRoll(posts, null, () => -3)).toEqual({ pick: posts[0], index: 0 });
    expect(pickRoll(posts, null, () => 7)).toEqual({ pick: posts[2], index: 2 });
  });
});
