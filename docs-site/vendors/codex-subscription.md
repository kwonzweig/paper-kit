---
title: Codex subscription
---
# Codex subscription

For a company that uses a Codex subscription: how the setup agent signs it in inside the instance.
Installing the CLI, the adapter and the models are on the [Codex](./codex.md) page.

Run every command here as the OS user that owns the installation. `<root>` is the instance
directory; `<root>/home` is the instance home, which the service gives the agents as `HOME`.

<a name="sign-in"></a>

## Sign in inside the instance home

Codex keeps its login under `CODEX_HOME`, which defaults to `~/.codex`. With `HOME` set to the
instance home that is `<root>/home/.codex`, inside the instance. The Codex adapter uses that login to prepare each agent’s managed Codex home.

The agent starts `env -u CODEX_HOME HOME=<root>/home codex login` as setup step 7 of
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md) says, gives the
user only the sign-in page to open and tells the user it signs this company in to Codex.

`env -u CODEX_HOME HOME=<root>/home codex login status` shows the login. Do not copy or link
`~/.codex` from another home: the host commands refuse a linked login directory, and a copy shares
that account with the other home.
