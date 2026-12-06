# Next.js Migration Checker

See what to keep, replace, or verify before moving a Next.js app off Vercel.
The checker reads your project locally and prints a checklist with file paths
and line numbers. It works with any Node.js or container hosting destination.

## Run the checker

Use Node.js 22 or later. No npm dependencies are required.

    node /path/to/nextjs-migration-checker/nextjs-migration-check.mjs /path/to/nextjs-app

Omit the project path to scan the current directory. For a monorepo, use the
workspace root when the app depends on packages elsewhere in the workspace.

## What it checks

- Next.js dependencies and static export configuration.
- Vercel Cron, Blob, runtime APIs, analytics, and project configuration.
- References to database, Redis, and public build variables.

The checker skips hidden files, including `.env` files, dependencies, and
symlinks inside the project. It prints no variable values and makes no network
requests or file changes. Use the results alongside a review of the dashboard
settings and a staging deploy. The scanner looks for common source patterns
and can miss integrations configured outside the code or through dynamic
references.

[Next.js migration guide](https://blossom88.com/blog/what-survived-a-nextjs-redeploy/)

## Run the tests

    node --test

[MIT License](LICENSE)
