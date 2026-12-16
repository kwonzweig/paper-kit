---
title: Claude Code subscription
---
# Claude Code subscription

For a company that uses a Claude Code subscription: how the setup agent signs it in inside the
instance, and the settings this account needs. Installing the CLI, the adapter and the models are
on the [Claude Code](./claude-code.md) page.

Run every command here as the OS user that owns the installation. `<root>` is the instance
directory; `<root>/home` is the instance home, which the service gives the agents as `HOME`.

<a name="sign-in"></a>

## Sign in inside the instance home

On Linux, Claude Code keeps its login in `~/.claude` and `~/.claude.json`. With `HOME` set to the
instance home, both files belong to this installation. Keep the user’s existing account skill and plugin sync preferences.

The agent starts the sign-in in the background as below, gives the user the page to open and tells
the user it signs this company in to Claude Code.

`claude auth login` offers two pages. The one it hands to the command in `BROWSER` returns to the
CLI on this machine's `localhost` when the user presses **Authorize**, and that click ends the
sign-in. The one it prints on its own output ("If the browser didn't open, visit: ...") ends in a
code to paste at the CLI's prompt instead. Give the user the first.

Make a private folder with a browser script of your own that only writes the URL it is given to a
file, and a pipe for the CLI's prompt. The folder goes into the private setup directory, the one
that step 1 of [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)
makes. The block prints the folder:

```sh
d=$(mktemp -d -p <private setup directory>)
mkfifo -m 600 "$d/input"
cat > "$d/browser" <<'EOF'
#!/bin/sh
printf '%s\n' "$1" > "$(dirname "$0")/url"
EOF
chmod 700 "$d/browser"
echo "$d"
```

The commands below may run in new shells, which do not know `$d`: write the folder it printed
wherever they say `<folder>`.

Start the sign-in so that it keeps running after your turn ends, even when each of your commands
is a call of its own such as `wsl -d <distribution> -u <user> -- ...`: a process started with `&`
or `setsid` ends with that call. On Linux `systemd-run --user` starts it under the user's own
service manager, which the instance's service already runs under, with nothing to install. Any way
that keeps the process and its output will do:

```sh
systemd-run --user --collect sh -c 'exec env -u CLAUDE_CONFIG_DIR HOME=<root>/home \
  PATH=<directory of nodePath>:/usr/local/bin:/usr/bin:/bin BROWSER=<folder>/browser \
  claude auth login <><folder>/input ><folder>/output 2>&1'
```

The service manager does not pass your `PATH` on, so the command sets the one the service gives
the agents.

Give the user the URL in `<folder>/url`. A browser on the same machine reaches its `localhost`, and
so does a browser on Windows for a WSL distribution. When the user presses **Authorize**, the
sign-in ends and the process exits.

If the user's browser is on another machine and cannot reach this machine's `localhost`, give the
user the URL from `<folder>/output` instead. Its page shows a code: the user reads it to you, and
you type it at the CLI's prompt with `printf '%s\n' '<code>' > <folder>/input`.

`env -u CLAUDE_CONFIG_DIR HOME=<root>/home claude auth status` then shows the login. Delete
`<folder>` once the sign-in has finished. Do not copy or link `~/.claude` from another home: the
host commands refuse a linked login, and a copy shares that account with the other home.

If the user gives up the sign-in, stop the process you started: for `systemd-run`,
`systemctl --user stop <unit>` with the unit it printed after `Running as unit:`. Then delete
`<folder>`.

**Verified on Linux under WSL, with the browser on Windows:** clean installs started the sign-in
this way with the real CLI, its input from the pipe and its output to a file under
`systemd-run --user`, and the user's click on **Authorize** ended it ("Login successful.").
**Not yet verified:** the code typed through `<folder>/input`.

<a name="macos"></a>

## macOS

Claude Code keeps its login in the user's Keychain, outside `HOME`. Two companies on one
Mac may then share one Claude Code login. This is not verified on a Mac.
