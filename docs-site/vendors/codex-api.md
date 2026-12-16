---
title: Codex API
---
# Codex API

For a company that uses a Codex API key: how the setup agent sets the key. Installing the CLI, the
adapter and the models are on the [Codex](./codex.md) page.

## Set the key {#sign-in}

The user puts the API key into the company as a Paperclip secret, and the agent sets it as
`OPENAI_API_KEY` in each Codex agent's environment. Paperclip writes it into the agent's managed
home.
