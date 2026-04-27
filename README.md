# pi-openai-responses-codex-align

Pi package that makes `openai-responses` payloads behave more like
`openai-codex-responses`.

It installs a Pi extension that rewrites outgoing Responses API payloads
before the provider request is sent.

## What it aligns

- moves `developer` / `system` messages into top-level `instructions`
- enables `tool_choice: "auto"`
- enables `parallel_tool_calls: true`
- adds `text: { verbosity: "medium" }` when missing
- ensures `include` contains `"reasoning.encrypted_content"`
- converts function tool `strict: false` to `strict: null`
- drops `prompt_cache_retention`
- drops synthetic `reasoning: { effort: "none" }`
- applies the same reasoning-effort clamping rules used by Pi's `openai-codex-responses`

## Install

```bash
pi install git:github.com/trotsky1997/pi-openai-responses-codex-align
```

Optionally pin a ref:

```bash
pi install git:github.com/trotsky1997/pi-openai-responses-codex-align@v0.1.0
```

## Files

- `extensions/fix-parallel-tool-calls.ts` — the extension loaded by Pi

## Notes

- This package aligns request-body behavior. It does not replace Pi's
  transport, retry, or websocket handling.
- The extension applies to Responses-style payloads broadly, not only `gpt-5.4`.
