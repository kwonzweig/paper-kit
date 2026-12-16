---
title: Daily upkeep
---
# Daily upkeep

Every day a script removes what the company's ended runs left on this computer and copies the company
to your Google Drive. It uses no AI. Paperclip starts it through the **Upkeep** employee and the
**Daily upkeep** [routine](https://docs.paperclip.ing/guides/projects-workflow/routines/), and each
run reports on its own Task.

When something goes wrong, that Task comes to you and says what. The other parts are done all the
same, and the next run that goes through closes the Task.

<a name="rules"></a>

## What it removes, copies and keeps

| What | Rule |
| --- | --- |
| Folders an agent's CLI made for one run ([Codex](../vendors/codex.md#run-homes)) | Removed a day after the run ended. |
| Logs of runs | Removed after 30 days. Tasks and their comments stay. |
| npm's downloads | Removed after 30 days. npm gets them again when it needs them. |
| The database | Backed up every day. After a successful Drive copy, this disk keeps the newest database backup. If the copy fails, it keeps one backup per day for the seven calendar days ending on the last successful database backup. |
| Daily backup on Google Drive | Holds the database, the agents' instructions, the skills and the company's ASM checkout with its history. The seven calendar days ending on the newest complete backup are kept. If the routine runs again on the same day, it keeps that day's first complete copy. |
| Attachments | The company's attachments stay on this disk so they open from Tasks. The routine copies them to Google Drive before publishing the daily backup and keeps files that exist only on Drive. |
| Free space | The Task comes to you when this disk, or drive C: of Windows, has less than 20 GB free, or Google Drive less than 2 GB. |

Not copied: the agents' sign-ins, the key that opens the company's
[secrets](https://docs.paperclip.ing/reference/api/secrets/), and project folders. Code belongs in its
Git repository.

<a name="drive"></a>

## Where the copies are

In `Paperclip/<company name>/` on the Google Drive you signed in with.

| Folder | Contents |
| --- | --- |
| `2026-12-16/` | That day's `database.sql.gz` and `files.tar.gz`. |
| `attachments/` | Every attachment, in `<company id>/issues/<Task id>/`. |

The company's instance sees only the files it made there itself, nothing else on your Drive.

If an attachment is missing from this disk, check the Task's folder on Google Drive. Copy the files
back with this command.

```sh
rclone --config "<root>/home/.config/rclone/rclone.conf" copy \
  "drive:Paperclip/<company name>/attachments/<company id>/issues/<Task id>" \
  "<root>/data/instances/<id>/data/storage/<company id>/issues/<Task id>"
```

<a name="psql"></a>

## Install the PostgreSQL client

The backup check and restore use `psql` to load the database copy. On macOS, install
[libpq with Homebrew](https://formulae.brew.sh/formula/libpq) using `brew install libpq`.
On Debian or Ubuntu, including under WSL, install `postgresql-client`. Paper Kit finds `psql` on
`PATH` and in Homebrew's usual libpq directories. For another location, set `PAPERCLIP_PSQL_PATH`
to the absolute path of `psql` when running `scripts/restore.mjs`.

<a name="setup"></a>

## Set it up

Setup does all of this for a new company. For a company without it, run these from the Paper Kit
checkout, which has to stay where it is: Paperclip runs the script from there.

1. Install [rclone](https://rclone.org/install/) from its own site; a Linux distribution's package can
   be years old. The company finds it in `/usr/local/bin`, `/usr/bin`, the folder of the `node` that
   runs Paperclip, and `/opt/homebrew/bin` on macOS.
2. Google wants each person to use a client of their own. The user opens
   [Personal mode](https://console.cloud.google.com/auth/overview/personal) with the Google account
   that will hold the copies, chooses **Desktop app**, continues and downloads the JSON file. Google
   reviews nothing, and only that account can use the client. The browser saves the file in the
   user's downloads: `~/Downloads` on a Mac, and with WSL, where the browser runs on Windows,
   `Users/<Windows user>/Downloads` under `/mnt/c`.
3. Sign the company in. The command prints a link and waits until the user has opened it and allowed
   the access.

   ```sh
   node scripts/drive.mjs sign-in --root <root> --client <JSON file>
   ```

   On a computer where rclone cannot open a browser itself, as inside WSL, it also prints
   `ERROR : Failed to open browser automatically (exec: "xdg-open": executable file not found in $PATH)`,
   and the sign-in still waits: take the `http://127.0.0.1:53682/auth?...` link from that output and
   open it in the user's browser.

   Another company of the same user can use the same file, with a sign-in of its own. Once this one
   has signed in, remove any copy of the file that you made, and tell the user in one line that their
   download can be deleted once every company has signed in.
4. Install the upkeep. The command runs it once and waits for the result, which can take hours for a
   company with many attachments. Paperclip runs nothing in a paused company, so there the command does
   the upkeep itself, and the routine starts once the company is active again.

   ```sh
   node scripts/daily-upkeep.mjs install --root <root> --company <company id> \
     --drive "drive:Paperclip/<company name>" --asm <ASM checkout>
   ```

   It then runs at 09:00 every day; `--time 22:30` sets another time. Run the command again to change
   a setting.
5. Check the copy with the [PostgreSQL client](#psql). The command restores the copy into a
   temporary database, counts what is in it and removes that database.

   ```sh
   node scripts/restore.mjs check --root <root> --drive "drive:Paperclip/<company name>"
   ```

When Google has ended the sign-in, for example after a changed password, the Task says so. Run step 3
again without `--client`.

<a name="restore"></a>

## Bring the company back

Install the [PostgreSQL client](#psql) before you restore a copy.

1. Do steps 1 and 2 of [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)
   and stop before a company is made.
2. Sign in to Google Drive as above, with a client from the same Google project. A client from another
   project does not see the copies.
3. If you kept the key of the company's secrets, put it at
   `<root>/data/instances/<id>/secrets/master.key` and restart the service. Without it the company
   comes back, but its secrets have to be entered again.
4. Restore. `--day 2026-12-16` takes that day in place of the newest.

   ```sh
   node scripts/restore.mjs restore --root <root> --drive "drive:Paperclip/<company name>"
   ```

5. The company comes back paused, with its agents, Tasks, history, skills and routines. On WSL the
   Board's logins come back with the database: sign in with the old company's, or, if it had none,
   with the `/board-claim/` link of [The Board's sign-in inside WSL](../manage-existing-company.md#wsl-sign-in). Sign in the
   agent accounts and reconnect GitHub, run the `install` command above, and then make the company
   active.
