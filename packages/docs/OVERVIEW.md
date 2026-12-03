# OVERVIEW.md: what openvidstudio is

openvidstudio is a free, open-source demo-video add-on for any software
project. Nothing on screen is generated: a real browser drives your real
app, and every frame is a capture of it. It's built on Remotion (React-based programmatic video)
and Playwright (real-browser automation), and it's driven entirely through
MCP tools by whatever AI coding agent you're already using (Claude Code,
Cursor, ChatGPT, or anything else that speaks MCP). There's no separate app
to open, no timeline editor, no manual keyframing.

## What this needs from your product

**Your frontend has to load and work in Chrome, driven by Playwright.** That is the whole
requirement, and it is a real one rather than a formality. If a human can open your app in
Chrome and click through it, this can film it. If they cannot, this cannot, and no option
changes that.

Concretely, it works on a web app you can reach at a URL: a dev server on localhost, a
staging deployment, a production site. It does not work on something that only runs behind
a login you cannot script, only renders in a native shell, or only exists as a design file.

Everything else in this project is downstream of that one capability. The camera work, the
narration, the render cache and the other renderers all operate on frames a real browser
produced, so a browser that cannot reach your product is the end of the line.

There are backends for a desktop window, a phone screen and a terminal, and they are useful
for the beats a browser genuinely cannot reach. They are not the point of the tool and they
are not held to the same standard: the browser path is the one that is measured, tuned and
tested end to end on every commit.

## The core idea

Launch and demo videos for software usually mean one of two compromises:
record a screen and cut it in a traditional editor (slow, and it looks like
a screen recording), or hand a brief to an AI video generator (fast, but
the UI, the product's actual text, and every detail a viewer would
recognize get hallucinated away).

openvidstudio does neither. It builds a cinematic camera, push-ins, drift,
shallow depth of field, an oversized cursor acting as an on-screen actor,
that moves over your product's real, DOM-rendered UI, composited from real
Playwright-captured screenshots and (v1 scope) full-viewport screen
recordings of the actual running app. Nothing on screen is invented: every
piece of product text a viewer can read came from the real product.

Where the real UI genuinely can't produce a shot (an atmosphere beat, a
desk/hands shot, some establishing texture that isn't product UI at all),
openvidstudio has an optional Higgsfield AI b-roll tier for exactly that
gap, and only that gap: an AI-generated clip never carries on-screen
product text or real UI, full stop. See `HIGGSFIELD.md` for that tier's
protocol: the calling agent generates the clip itself over its own
Higgsfield MCP connection, and openvidstudio's `import_higgsfield_clip`
tool only ingests the result into this pipeline's asset convention.

## Why not a hosted AI-storyboard tool?

There are hosted, MCP-callable pipelines that go storyboard to AI-generated
visuals plus VO plus music plus captions in one pass (Motion.so is one real
example). Those are genuinely fast for a rough pacing/storyboard draft to
react to, and openvidstudio doesn't try to replace that use case.

But that whole model, AI-generated visuals standing in for the product,
is the opposite of why openvidstudio exists: no traditional editor, no
AI-generated footage of the product itself, pixel-perfect real UI on
screen. openvidstudio deliberately doesn't work that way. A tool like that
isn't a component of this pipeline and isn't the model to reach for when
the goal is a video that shows what a real product actually looks like.

## The intended flow

Five steps, the same grouping `TOOLS.md` uses:

1. **Plan.** The calling agent asks the guided question set in `PLANNING.md`
   (or folds a pasted README or feature list into the same beat candidates),
   then drafts `beats.json`: timing, VO, and a decided `captureMethod` for every
   beat, per `PLANNING.md`'s decision tree. It shows the dev the full draft, not
   a summary, and gets explicit approval before writing anything to disk. This
   gate is a protocol rule for the calling agent, not something the tooling
   enforces.
2. **Capture.** Screenshots and recordings of the real, running product, per
   `CAPTURE.md`'s protocol.
3. **Build.** One scene per beat, narration, captions, sound and the stitched
   composition, following `PIPELINE.md` and `STYLE.md`'s binding art-direction
   rules.
4. **Review.** Stills, contact grids and the render checks in `validate_scenes`,
   before a full render and after it (`PIPELINE.md`'s QC loop).
5. **Finish.** The render, loudness, poster, description and any other
   rendition (`PIPELINE.md`, `PRESETS.md`).

## Doc map

| Doc | What it covers |
|---|---|
| `PIPELINE.md` | Step-by-step: beats.json, scenes, composition, QC loop, render |
| `STYLE.md` | Binding art-direction rules: camera, depth of field, lighting, cursor, motion, palette, type |
| `CAPTURE.md` | The real-capture protocol for screenshots and screen recordings: the Playwright zoom-desync bug and its fix |
| `PLANNING.md` | The guided intake to beats.json protocol, including the capture-method decision tree |
| `SCRIPT.md` | VO pacing, duration math and the claim-obligates-visual writing rule |
| `CREATIVE.md` | How to make the video good: story, hooks, pacing to music, camera grammar, captions, the review rubric |
| `PRESETS.md` | Five fixed recipes over the same tools: a silent README GIF, a fast screen-recording cut, pure motion graphics, a capped two-minute demo, a full walkthrough |
| `NARRATION.md` | Voice-over: engines, pace, word timings, music and sound effects, the score |
| `API.md` | Every `@openvidstudio/core` primitive, with a rendered still |
| `TOOLS.md` | Every MCP tool the server registers, one line each. Generated from the server |
| `CLIENTS.md` | Adding the server to Claude Desktop, Cursor, VS Code and Claude Code: the command, the config file per OS, restart, verify |
| `PRIMITIVE-AUDIT.md` | An audit of every `@openvidstudio/core` primitive: what it does, what it lacks and a reference to compare it to, with a ranked gap list |
| `PRIMITIVES.md` | How to add a primitive: a core component, or a catalog entry that `add_motion_primitive` writes into a project |
| `HIGGSFIELD.md` | AI b-roll tier protocol: prerequisites, the `hasHiggsfield` config gate, provenance scope, prompt-writing guidance, and how `import_higgsfield_clip` ingests a clip the calling agent already generated |
