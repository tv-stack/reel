# Security

## Supported versions

Fixes go into the latest published version of `@js-stack/reel`. Before 1.0, only the latest minor
version gets them.

## Reporting a problem

Please do not open a public issue. Report it privately with a GitHub security advisory:
the repository's **Security** tab, then **Report a vulnerability**. Include:

- what the problem is and what an attacker could do with it;
- the version of reel, Node and Chrome, and the operating system;
- the smallest composition or command that shows it.

You will get an answer within a week. Once a fix is published, the advisory is made public with
credit to you, unless you prefer otherwise.

## What reel trusts

reel runs your composition's code in a headless Chrome and its own CLI with your permissions, as
a build tool does. A composition is code: render only compositions you trust. The static server
of `reel still`, `reel render` and `reel preview` listens on 127.0.0.1 only. `reel preview` can
write the JSON files a composition imports (its data editor); it serves only the folders you
give it.
