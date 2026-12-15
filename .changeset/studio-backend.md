---
"@js-stack/reel": minor
---

Add the `reel studio` CLI alias and Studio backend APIs: universal `<Sequence>` and JSX source location introspection in studio builds, shared studio player protocol (`inspect`, transient in-memory `override`, surface `capture`, `window.__reelPlayer`), safe targeted AST source patcher (preserving comments, formatting, and dynamic expressions with SHA-1 etag conflict detection), and studio HTTP endpoints (`/api/inspect`, `/api/file` with self-write watcher suppression, `/api/patch`, `/api/assets`, and `/api/render` with SSE progress and cancel). The studio and player servers answer only requests from this machine (loopback `Host` and `Origin`).
