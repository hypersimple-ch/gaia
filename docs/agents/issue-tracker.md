# Issue tracker: GitHub

Issues and specs live in `hypersimple-ch/hyperdesk`. Use `gh` from this repo.

## Conventions

- Create: `gh issue create --title "..." --body "..."`.
- Read: `gh issue view <number> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,body,labels,comments`.
  Add label/state filters as needed.
- Comment: `gh issue comment <number> --body "..."`.
- Labels: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`.
- Close: comment with the explanation, then `gh issue close <number>`.
  On already-closed issues, post comments separately.
- Before the session's first issue creation, verify
  `gh repo view --json nameWithOwner` targets `hypersimple-ch/hyperdesk`.

## Parent issues and blockers

Use native GitHub sub-issues and dependencies where available.

- With gh 2.94+: `gh issue create --parent <parent> ...` or
  `gh issue edit <parent> --add-sub-issue <child>`.
- With older gh: POST `repos/{owner}/{repo}/issues/<parent>/sub_issues`
  with `sub_issue_id=<child-database-id>` via `gh api`.
- Add blockers with `gh issue edit <child> --add-blocked-by <blocker>`
  (gh 2.94+), or POST
  `repos/{owner}/{repo}/issues/<child>/dependencies/blocked_by`
  with `issue_id=<blocker-database-id>`.
- Fetch database IDs with
  `gh api repos/{owner}/{repo}/issues/<number> --jq .id`;
  these are not issue numbers or node IDs.
- If native relationships are unavailable, put `Part of #<parent>` and
  `Blocked by: #<n>, #<n>` at the top of child bodies; list children
  in the parent's task list.
- Unblocked means every blocker is closed. Native open-blocker count:
  `gh api repos/{owner}/{repo}/issues/<number> --jq .issue_dependencies_summary.blocked_by`.

## Pull requests as a triage surface

**PRs as a request surface: no.**

If enabled later, use `gh pr view`, `gh pr diff`, `gh pr comment`,
`gh pr edit`, and `gh pr close` for corresponding operations.
Read the PR body and comments separately.
List external open PRs via the pulls API, excluding authors with
OWNER, MEMBER, or COLLABORATOR association.
Issues and PRs share numbers; resolve ambiguous references before acting.

## Skill operations

- "Publish to the issue tracker": create a GitHub issue.
- "Fetch the relevant ticket": read the GitHub issue.

## Wayfinding operations

- Map: one issue labelled `wayfinder:map`, containing Notes,
  Decisions-so-far, and Fog.
- Children: link tickets as sub-issues; use the parent/task-list fallback
  above when unavailable. Labels: `wayfinder:<type>`, where type is
  research, prototype, grilling, or task.
- Frontier: first open child in map order without an open blocker or assignee.
- Claim: `gh issue edit <number> --add-assignee @me`;
  the driving session's first write.
- Resolve: comment with the answer, close the ticket, then append a gist
  and link to the map's Decisions-so-far.
