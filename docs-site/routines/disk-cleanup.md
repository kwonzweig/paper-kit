---
title: Disk cleanup
---
# Disk cleanup

Once a week CAO removes what the company's work left outside Paperclip's own folders: clones and work
folders of closed Tasks, containers, volumes and images of test stacks, and temporary files.
[Daily upkeep](./daily-upkeep.md) takes care of what is inside them. The
[routine](https://docs.paperclip.ing/guides/projects-workflow/routines/) is
`company/tasks/disk-cleanup/TASK.md` in the Paper Kit repository.

CAO looks only in the company's cleanup folders and keeps:

- what a running process, service, container or project workspace uses;
- a checkout with work that is not pushed;
- a backup, a database dump, or a release that a service could go back to;
- what it could remove only by changing its permissions;
- what it cannot tie to a closed Task of this company;
- anything with a file whose name suggests secrets. It never opens such a file.

Each run lists on its Task what it removed, what it kept for the Board to decide, and the free disk
space before and after.

<a name="setup"></a>

## Set it up

Setup turns it on for Sundays at 10:00. This line at the end of the routine's description names the
cleanup folders:

```text
Cleanup folders: <folder>, <folder>
```

Setup writes `<root>/home`, where the company's agents work. Add only folders where nobody but this
company works. A company with an OS user of its own can name that user's home. Where the instance runs
under a person's own login, as on macOS, never name the person's home.

`node scripts/import.mjs routines --replace disk-cleanup` keeps this line.
