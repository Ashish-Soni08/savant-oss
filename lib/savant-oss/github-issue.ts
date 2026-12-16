import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  IssueAvailability,
  IssueComment,
  IssuePreflight,
  IssueReference,
  LinkedPullRequest,
} from "./types";

const execFileAsync = promisify(execFile);

interface IssueWire {
  html_url: string;
  title: string;
  body: string | null;
  state: string;
  assignees?: Array<{ login: string }>;
  pull_request?: unknown;
}

interface CommentWire {
  body: string | null;
  html_url: string;
  user?: { login?: string } | null;
}

interface TimelineWire {
  event?: string;
  source?: {
    issue?: {
      number?: number;
      html_url?: string;
      state?: string;
      pull_request?: unknown;
    };
  };
}

export interface FetchIssueOptions {
  token?: string;
  fetchImpl?: typeof fetch;
}

export function parseIssueReference(input: string): IssueReference {
  const value = input.trim();
  const url = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)(?:[/?#].*)?$/i.exec(
    value,
  );
  const shorthand = /^([^/\s]+)\/([^/\s#]+)(?:#|\/)(\d+)$/.exec(value);
  const match = url ?? shorthand;
  if (!match) {
    throw new Error(
      `Invalid GitHub issue "${input}". Use https://github.com/owner/repo/issues/123 or owner/repo#123.`,
    );
  }
  const owner = match[1]!;
  const repo = match[2]!.replace(/\.git$/, "");
  const number = Number(match[3]);
  return { owner, repo, number, url: `https://github.com/${owner}/${repo}/issues/${number}` };
}

export function determineIssueAvailability(input: {
  state: string;
  assignees: string[];
  comments: IssueComment[];
  linkedPullRequests: LinkedPullRequest[];
}): { availability: IssueAvailability; evidence: string[] } {
  if (input.state.toLowerCase() !== "open") {
    return { availability: "closed", evidence: [`Issue state is ${input.state}.`] };
  }
  if (input.linkedPullRequests.length > 0) {
    return {
      availability: "has_pr",
      evidence: input.linkedPullRequests.map(
        (pullRequest) => `Linked pull request #${pullRequest.number}: ${pullRequest.url}`,
      ),
    };
  }
  if (input.assignees.length > 0) {
    return {
      availability: "claimed",
      evidence: [`Assigned to ${input.assignees.join(", ")}.`],
    };
  }
  const claimPattern =
    /(?:\b(?:i|we)(?:'m| am|'re| are)?\s+(?:working on|taking|claiming)\s+(?:this|a fix|a pr)|\b(?:i'll|i will|we'll|we will)\s+(?:work on|take|fix|open)\b|\bassign (?:me|this to me)\b|\b(?:claiming|taking) this\b)/i;
  const claims = input.comments.filter((comment) => claimPattern.test(comment.body));
  if (claims.length > 0) {
    return {
      availability: "claimed",
      evidence: claims.map((comment) => `Possible claim by ${comment.author}: ${comment.url}`),
    };
  }
  return {
    availability: "available",
    evidence: ["Issue is open, unassigned, and has no detected claim or linked pull request."],
  };
}

async function ghApi(path: string): Promise<unknown> {
  const { stdout } = await execFileAsync("gh", ["api", path], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

export async function fetchIssuePreflight(
  referenceInput: string,
  options: FetchIssueOptions = {},
): Promise<IssuePreflight> {
  const reference = parseIssueReference(referenceInput);
  const base = `repos/${reference.owner}/${reference.repo}/issues/${reference.number}`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = options.token ?? process.env.GITHUB_TOKEN;

  const request = async (path: string): Promise<unknown> => {
    try {
      const response = await fetchImpl(`https://api.github.com/${path}`, {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "savant-oss",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!response.ok) {
        throw new Error(`GitHub API ${response.status} for ${path}: ${await response.text()}`);
      }
      return await response.json();
    } catch (error) {
      if (options.fetchImpl) throw error;
      return ghApi(path);
    }
  };

  const [issueRaw, commentsRaw, timelineRaw] = await Promise.all([
    request(base),
    request(`${base}/comments?per_page=100`),
    request(`${base}/timeline?per_page=100`),
  ]);
  const issue = issueRaw as IssueWire;
  const comments = (commentsRaw as CommentWire[]).map((comment) => ({
    author: comment.user?.login ?? "unknown",
    body: comment.body ?? "",
    url: comment.html_url,
  }));
  const pullRequestMap = new Map<number, LinkedPullRequest>();
  for (const event of timelineRaw as TimelineWire[]) {
    if (event.event !== "cross-referenced" && event.event !== "referenced") continue;
    const source = event.source?.issue;
    if (!source?.pull_request || !source.number || !source.html_url) continue;
    pullRequestMap.set(source.number, {
      number: source.number,
      url: source.html_url,
      state: source.state ?? "unknown",
    });
  }
  if (issue.pull_request) {
    pullRequestMap.set(reference.number, {
      number: reference.number,
      url: reference.url,
      state: issue.state,
    });
  }
  const linkedPullRequests = [...pullRequestMap.values()].sort((a, b) => a.number - b.number);
  const assignees = (issue.assignees ?? []).map((assignee) => assignee.login).sort();
  const availability = determineIssueAvailability({
    state: issue.state,
    assignees,
    comments,
    linkedPullRequests,
  });

  return {
    ...reference,
    title: issue.title,
    body: issue.body ?? "",
    state: issue.state,
    assignees,
    comments,
    linkedPullRequests,
    ...availability,
  };
}
