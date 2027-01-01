# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2027-01-01 · reverb-remover is blocked on owner-side Cloudflare account D1 limit (max databases reached, 11 DBs all belonging to other sites). Site needs reverb-remover-preview and reverb-remover D1 databases bound as DB in [env.prev — why: wrangler d1 create fails "maximum number of D1 databases"; d1 info reverb-remover-local: not found in API; worker.mjs catch returns 503 "Missing D1 binding: DB"; contact save (owner B1) fails for the same reason. (from run_ce487924-a57)
- 2026-12-26 · Reverb Remover 首页首屏草稿已通过 self_check（源码级）但从未渲染：站方 Cloudflare 浏览器配额在 design 阶段两轮均报 owner_browser_unavailable:daily_allowance_spent。构建/QA 阶段必须实际渲染 /（1440 与 390），核对工具在首屏、控件态与对比度，设计契约不能替代这次渲染验证。 — why: render_draft 连续两轮 owner_browser_unavailable:daily_allowance_spent；契约 check_design 通过不等于渲染测量通过。 (from run_7f61ae6c-38c-design)

## Lessons
_(none yet)_
