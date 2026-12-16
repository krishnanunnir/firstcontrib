# firstcontrib

**Find your next open source contribution in the projects you already care about.**

Finding a good issue to work on is the hardest part of contributing to open source. firstcontrib looks at the repositories a GitHub user has starred and lists their freshest open issues, newest first. Flip on **Beginner-friendly only** to see just the issues labelled `good first issue`, `first-timers-only` and similar.

Every search is a link you can share: `/?username=octocat&days=30&beginner=1`.

## Run it

You need Node.js 22.9 or newer and a GitHub token. A [fine-grained token](https://github.com/settings/personal-access-tokens) with no extra permissions is enough, because it only reads public data.

```sh
cp .env.example .env    # then paste your token into GITHUB_TOKEN
npm start               # http://localhost:3000
```

There is nothing to install: the app has zero dependencies.

| Command       | What it does                       |
| ------------- | ---------------------------------- |
| `npm start`   | Start the server                   |
| `npm run dev` | Start it and restart on changes    |
| `npm test`    | Run the tests (`node --test`)      |

## How it works

```
public/        the page: index.html, style.css, app.js (no build step)
server.js      serves the page and GET /api/issues
src/github.js  queries GitHub's GraphQL API
test/          node:test tests
```

1. The page calls `/api/issues?username=…&days=…&beginner=1`.
2. The server fetches the user's 100 most recently starred repositories, skips archived ones, then asks GitHub for their recent open issues 25 repositories per query, in parallel. (One big query trips GitHub's GraphQL resource limits.)
3. Issues opened within the chosen range are sorted newest first and sent back as JSON. The page renders them with real label colors, a short excerpt and the comment count. An issue with no comments yet is often still up for grabs.

## Deploy

Any host that runs Node works (Render, Railway, Fly.io, a VPS). Set `GITHUB_TOKEN` (and optionally `PORT`) and run `npm start`.

## Contributing

Issues and pull requests are welcome. Run `npm test` before you open a PR.

## License

[Mozilla Public License 2.0](LICENSE)
