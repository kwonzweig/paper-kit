---
schema: agentcompanies/v1
kind: task
name: Disk cleanup
slug: disk-cleanup
assignee: cao
recurring: true
---

# Disk cleanup

Each company removes the files its own work leaves on this computer, so the disk does not fill with
files nothing uses. The Daily upkeep routine already removes what ended runs leave inside the
Paperclip instance; this one takes the rest. Never touch another company's files, another person's
files or anything a running process, service or container uses.

**Company-specific setup** at the end of this description names the cleanup folders: the folders
where only this company's runs work. If that line is missing, ask the Board for it and keep the
routine paused until it is recorded. Search nowhere else, and leave everything under the instance's
`data` folder alone: Paperclip keeps the company there.

For each occurrence:

1. Note the free disk space. Then find in the cleanup folders what this company's runs left for
   Tasks that are done or cancelled: folders and clones whose name carries the Task identifier (such
   as `abc123-src` for ABC-123), and temporary files. Also find containers and volumes whose mounts
   or project folder are inside the cleanup folders, and images built from those folders, when their
   name carries such a Task identifier.
2. Keep an item, and say why on this Task, when any of these holds:
   - its Task is not done or cancelled, or you cannot tie it to a Task of this company;
   - a running process, a service, a running container or a project workspace uses it;
   - it is a Git checkout with uncommitted changes, stashes or commits that no remote branch has;
   - it is or holds a backup or a database dump, or it is a release or deployment folder (such as
     `production-*`) that a service could go back to. The Board decides on these;
   - removing it would take a change of its permissions or owner: someone may have made it
     read-only to keep it;
   - it is or contains a file whose name suggests secrets: `*.env*`, `*.pem`, `*.key`, `id_*`,
     `auth.json`, `.netrc`, `.git-credentials`, or a name with `secret`, `token`, `password`,
     `credential` or `access` in it. Decide from names only: never open, print or search such a
     file, and leave such files out whenever you search inside folders (for example with
     `grep --exclude`). Name its path for the Board.
3. Remove the other items. Record each one, its Task and the space it freed.
4. End with the free disk space before and after, and the items kept for the Board to decide. For
   items an earlier Disk cleanup Task already listed for the Board, give how many there are and link
   that Task instead of listing them again.
