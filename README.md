# Cubicle

Cubicle is a local coordination app for two design agents working on the same Figma task loop.

Roles:
- `designer`: executes hands-on work in Figma
- `design-lead`: reviews results, requests revisions, and approves work

The app tracks:
- queued tasks
- task state
- active turn
- review timeline
- stop requests
- Figma links

## Local run

```bash
npm run dev
```

Open:
- `http://127.0.0.1:4310`

## Practical setup

Use three windows:
- Window 1: Cubicle web app
- Window 2: Codex session for `design-lead`
- Window 3: Codex session for `designer`

Both Codex sessions should have access to the same Figma MCP connection and the same file link for the current task.

Important rule:
- `designer` makes the hands-on changes
- `design-lead` reviews the result after each pass
- only one role acts at a time

## Workflow

1. Create a task in Cubicle.
2. Lead defines the brief and acceptance criteria.
3. Designer executes in Figma.
4. Lead reviews every submission.
5. Loop continues until approved or stopped.

## Task states

- `queued`
- `lead_preparing`
- `designer_working`
- `in_review`
- `revision_requested`
- `approved`
- `stopped`

## Current MVP

This version includes:
- local JSON-backed store
- queue UI
- task detail UI
- timeline by task
- stop control
- per-task review/submission form

This version does not yet include:
- automatic Codex worker polling
- direct Figma API writes from the app itself
- auth or multi-user access
