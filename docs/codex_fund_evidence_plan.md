# Web Agent Proxy SDK — Evidence Plan for Codex Open Source Fund

Goal: build real, independently-verifiable evidence against the two things a
reviewer actually checks — adoption/ecosystem relevance, and Codex usage in
the project's own workflow — before applying. Every item below produces
something a reviewer can click and confirm themselves. Nothing here is a
claim without a link behind it.

**Guardrail:** no purchased/sockpuppet stars, no invented testimonials, no
"used in production by [company]" claims without an actual named, linkable
user who consents to be quoted. A reviewer who catches one fabricated claim
discounts everything else in the application, and it's a reputational risk
independent of whether this specific fund catches it.

---

## Pillar A — Real adopters

Current state: 0 stars, 0 forks, no visible external usage. Target before
applying: a small number of *real* people who tried it, plus public,
checkable numbers.

1. **Ship it where its actual users already are.**
   - `Show HN` post once the README has a working quick-start and a demo
     GIF/video. Frame it around the concrete problem (agents getting
     blocked by anti-bot systems, or leaking session data to proxy infra),
     not the tech stack.
   - Post in the LangChain, LlamaIndex, AutoGen, and CrewAI Discord/GitHub
     Discussions "show and tell" channels — these are the exact frameworks
     the SDK integrates with, so it's on-topic, not spam.
   - r/AI_Agents, r/LocalLLaMA, r/LangChain if relevant — one honest post,
     not repeated cross-posting.

2. **Track public, checkable adoption signals.**
   - Publish `sdk-js` to npm and `sdk-python` to PyPI if not already done.
     Download counts on both are public and independently verifiable — this
     is the single best "adoption" evidence you can show that nobody can
     accuse you of faking.
   - Let GitHub stars/forks accrue organically from the above — do not
     inflate. A reviewer weighs 15 genuine stars from real accounts higher
     than 500 that don't survive a spot check.

3. **Collect real feedback, attributed and linkable.**
   - After 5–10 people actually try it (from step 1), ask 2–3 for a short
     honest quote you can put in the README with a link to their GitHub —
     only with explicit permission, and only if the quote is genuinely
     theirs. A single real quote from a known OSS contributor beats ten
     anonymous ones.

---

## Pillar B — Real integrations

Current state: the README claims LangChain/LlamaIndex/AutoGen/CrewAI
support, but there's no evidence a reviewer can run.

1. **Build one runnable example per framework**, each in
   `examples/<framework>/` with its own README: install, run, expected
   output. These must actually execute against the bridge server, not be
   pseudocode.
2. **Submit to each framework's community integrations list**, if one
   exists (many maintain a docs page or registry of community tools/plugins
   — e.g. LangChain's "Integrations" docs accept community PRs). Getting
   listed there is strong evidence because it's a third party's page, not
   yours.
3. **Open one real PR to a downstream OSS agent project** (e.g. an
   open-source browser-use / computer-use agent repo) adding WAP as an
   optional transport/backend. Doesn't need to be merged to count as
   evidence — a real, linkable PR with discussion shows genuine ecosystem
   engagement. If it does get merged, that's a strong Pillar A + B signal
   at once.

---

## Pillar C — Compelling technical case

Current state: README claims AES-256-GCM E2E encryption and anti-bot
avoidance; `docs/e2ee-guide.md` and `docs/architecture.md` already document
the design, but there's no reproducible benchmark evidence yet.

1. **Expand the existing `docs/e2ee-guide.md` / `docs/architecture.md`**
   into a technical write-up (blog post or `docs/design.md`) that also
   covers: the actual threat model, why a bridge server normally *can* see
   plaintext traffic and how this one specifically can't, and —
   importantly — current limitations and what's still unproven. Reviewers
   trust write-ups that admit limits more than ones that don't.
2. **Commit a reproducible benchmark/test suite**, not just "119+ tests
   passing" as a claim. E.g.: latency overhead vs. a plain proxy, success
   rate against a documented, disclosed set of anti-bot test targets, run
   via a `benchmarks/` script anyone can execute and get the same numbers
   from. Reproducible-by-a-stranger is the bar.
3. **Self-authored threat model / security review doc**, clearly labeled as
   self-assessment (don't imply a third-party audit unless one actually
   happens). If budget allows later, a real third-party review is strong
   evidence — but don't claim one prematurely.

---

## The Codex-specific requirement (separate from adoption)

The fund specifically wants projects using **Codex** in their own OSS
workflow — this is independent of adoption evidence.

- Wire an actual Codex-based GitHub Action into this repo: PR review
  comments, or release-note/changelog generation, or dependency-update
  triage. Needs to be real and running on real PRs/releases, not a one-off
  demo commit.
- Document it in `CONTRIBUTING.md` or `docs/codex-workflow.md` so a
  reviewer can see it's part of the actual maintainer loop, not staged for
  the application.

---

## Suggested sequence (4–6 weeks)

| Week | Focus |
|------|-------|
| 1 | Quick-start + demo video/GIF in README; publish npm/PyPI packages |
| 2 | Build the 4 framework examples (Pillar B.1); commit benchmark suite (C.2) |
| 3 | Show HN + framework Discord posts (A.1); open the downstream PR (B.3) |
| 4 | Wire Codex workflow into repo (Codex-specific requirement) |
| 5 | Collect 2–3 real attributed quotes; write the technical design doc (C.1) |
| 6 | Review everything against this checklist, then apply |

## Pre-application checklist

- [ ] npm/PyPI download counts are real and public
- [ ] At least one framework example is runnable end-to-end by a stranger
- [ ] At least one downstream integration PR is open (merged or not)
- [ ] Benchmark suite produces reproducible numbers, script included
- [ ] Every quote/testimonial in the README is real, attributed, linkable
- [ ] Codex is actually running in a repo workflow, not staged
- [ ] No claim in the application lacks a link a reviewer can click
