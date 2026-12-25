import { afterEach, describe, expect, it, vi } from "vitest";

import { commitMedia, packages } from "@/lib/github-commit.server";

const file = (name: string, size: number) => ({ path: name, bytes: new Uint8Array(size) });

describe("packages", () => {
  it("keeps one post's files in one commit while they fit", () => {
    const parts = packages([file("1-photo.jpg", 400_000), file("2-photo.jpg", 400_000)]);
    expect(parts).toHaveLength(1);
    expect(parts[0]?.map((entry) => entry.path)).toEqual(["1-photo.jpg", "2-photo.jpg"]);
  });

  it("splits a post that is too big for one commit into packages", () => {
    const parts = packages([file("a.mp4", 6 * 1024 * 1024), file("b.mp4", 6 * 1024 * 1024)]);
    expect(parts).toHaveLength(2);
    expect(parts[0]?.[0]?.path).toBe("a.mp4");
    expect(parts[1]?.[0]?.path).toBe("b.mp4");
  });

  it("never drops or reorders a file", () => {
    const files = [
      file("a", 6 * 1024 * 1024),
      file("b", 100),
      file("c", 6 * 1024 * 1024),
      file("d", 100),
    ];
    const flat = packages(files).flat();
    expect(flat.map((entry) => entry.path)).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps a single file that is over the budget in a package of its own", () => {
    const parts = packages([file("huge.mp4", 19 * 1024 * 1024), file("small.jpg", 1000)]);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toHaveLength(1);
  });

  it("has nothing to commit when there are no files", () => {
    expect(packages([])).toEqual([]);
  });
});

describe("commitMedia", () => {
  const original = process.env;

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = original;
  });

  it("addresses every call under the repository, or GitHub answers 404", async () => {
    process.env = { ...original, GITHUB_TOKEN: "token" };
    const answers: Record<string, unknown> = {
      "/git/ref/heads/main": { object: { sha: "parent" } },
      "/git/commits/parent": { tree: { sha: "base" } },
      "/git/blobs": { sha: "blob" },
      "/git/trees": { sha: "tree" },
      "/git/commits": { sha: "commit" },
      "/git/refs/heads/main": {},
    };
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const path = url.replace("https://api.github.com/repos/bnjmnbrmr/tweetfolio", "");
        if (!(path in answers)) throw new Error(`unexpected GitHub request: ${url}`);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify(answers[path]),
        } as unknown as Response;
      }),
    );

    await expect(commitMedia([file("1-photo.jpg", 10)], "Add media")).resolves.toBe(1);
    expect(
      asked.every((url) => url.startsWith("https://api.github.com/repos/bnjmnbrmr/tweetfolio/")),
    ).toBe(true);
  });
});
