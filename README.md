# Vercel Migration Checker for Next.js

See what to keep, replace, or verify before moving a Next.js app off Vercel.
The checker reads your project locally and prints a checklist with file paths
and line numbers. It works with any Node.js or container hosting destination.

<p>
  <a href="https://blossom88.com/"><img src="https://blossom88.com/_docs/assets/images/logos/blossom.webp" alt="" width="24" height="24"> <strong>Blossom</strong></a><br>
  Deploy Next.js in your own cloud. Blossom handles the servers.
</p>

[Vercel Migration Checker for Next.js on Blossom](https://blossom88.com/tools/nextjs-migration-checker/)

## Run the checker

Use Node.js 22 or later. No npm dependencies are required.

    node /path/to/vercel-nextjs-migration-checker/nextjs-migration-check.mjs /path/to/nextjs-app

Omit the project path to scan the current directory. For a monorepo, use the
workspace root when the app depends on packages elsewhere in the workspace.

## Example run

This run scanned the sample app from the
[worked migration](https://blossom88.com/blog/what-survived-a-nextjs-redeploy/#worked-migration).
To check your app, run the command from the checker directory and replace
`../nextjs-migration` with your project path.

```console
$ node nextjs-migration-check.mjs ../nextjs-migration
Next.js migration check

KEEP  Next.js runtime
  package.json
  Run your production build on Node.js. Check your Node version and package build and start scripts.

REPLACE  Vercel Cron
  vercel.json
  Schedule the same work on the new host. Verify its timezone and keep only one scheduler active at cutover.

VERIFY  HTTP cron authentication
  app/api/cron/route.js:4
  If the new scheduler calls your existing cron route, send the expected bearer token. A scheduled command can call the job directly.

VERIFY  Database or Redis configuration
  lib/store.mjs:7
  Keep the existing service if the new host can reach it. If you move the data, verify the import and update the connection.

Also check dashboard settings and integrations, then test a production build on the destination.
```

For this app, keep the Node.js runtime, move the cron schedule, and test the
PostgreSQL connection from your new host. Each finding points to where you
can start in the code.

**Read on the Blossom blog**

[How to Move a Next.js App from Vercel to Your Own Server](https://blossom88.com/blog/what-survived-a-nextjs-redeploy/)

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

## Run the tests

    node --test

[MIT License](LICENSE)
