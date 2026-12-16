import { describe, expect, it } from "vitest";
import { determineIssueAvailability, parseIssueReference } from "../github-issue";

const linkedPullRequest = {
  number: 99,
  url: "https://github.com/nodejs/undici/pull/99",
  state: "open",
};

describe("GitHub issue preflight", () => {
  it("parses canonical issue URLs and owner/repo#number shorthand", () => {
    expect(parseIssueReference("https://github.com/nodejs/undici/issues/6372")).toEqual({
      owner: "nodejs",
      repo: "undici",
      number: 6372,
      url: "https://github.com/nodejs/undici/issues/6372",
    });
    expect(parseIssueReference("graphql/graphql-js#5152").number).toBe(5152);
    expect(parseIssueReference("nodejs/undici/123").url).toBe(
      "https://github.com/nodejs/undici/issues/123",
    );
    expect(() => parseIssueReference("not an issue")).toThrow(/invalid github issue/i);
  });

  it("deterministically prioritizes closed, linked PR, assignment, and claim evidence", () => {
    expect(
      determineIssueAvailability({
        state: "closed",
        assignees: ["maintainer"],
        comments: [],
        linkedPullRequests: [linkedPullRequest],
      }).availability,
    ).toBe("closed");
    expect(
      determineIssueAvailability({
        state: "open",
        assignees: [],
        comments: [],
        linkedPullRequests: [linkedPullRequest],
      }).availability,
    ).toBe("has_pr");
    expect(
      determineIssueAvailability({
        state: "open",
        assignees: ["octocat"],
        comments: [],
        linkedPullRequests: [],
      }).availability,
    ).toBe("claimed");
    const claimed = determineIssueAvailability({
      state: "open",
      assignees: [],
      comments: [
        { author: "octocat", body: "I am working on this issue", url: "comment-url" },
      ],
      linkedPullRequests: [],
    });
    expect(claimed.availability).toBe("claimed");
    expect(claimed.evidence).toEqual(["Possible claim by octocat: comment-url"]);
    expect(
      determineIssueAvailability({
        state: "open",
        assignees: [],
        comments: [
          { author: "reporter", body: "This happens on every request", url: "comment" },
        ],
        linkedPullRequests: [],
      }).availability,
    ).toBe("available");
  });
});
