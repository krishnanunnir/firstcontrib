# firstcontrib

**Find your next open source contribution in the projects you already care about.**

👉 **[bizzaretor.com/firstcontrib](https://bizzaretor.com/firstcontrib/)**

Finding a good issue to work on is the hardest part of contributing to open source. firstcontrib looks at the repositories a GitHub user has starred and lists their freshest open issues, newest first. Flip on **Beginner-friendly only** to see just the issues labelled `good first issue`, `first-timers-only` and similar.

Every search is a link you can share: `?username=octocat&days=30&beginner=1`.

## How it works

It's a static site with no server, no build step and no dependencies. The browser talks to GitHub's public API directly:

1. `GET /users/{username}/starred` fetches the user's 100 most recently starred repositories (kept for the rest of the visit).
2. One `GET /search/issues` call finds the open issues created in the chosen range across all of them, newest first, with an optional `label:` filter for beginner-friendly issues.

No token is needed, so each visitor uses their own GitHub allowance: 60 requests an hour and 10 searches a minute. Large result sets show the newest 100.

```
index.html   the page
style.css    the design
app.js       form, URL state and rendering
github.js    the two GitHub API calls and the result mapping, shared with the CLI
cli.js       the CLI argument parsing, token handling and output
bin/         the executable firstcontrib entry point
test/        node:test tests
```

## Run it locally

```sh
npm start   # serves the folder at http://localhost:3000
npm test    # needs Node.js 22+
```

Any static file server works: the page is plain HTML, CSS and ES modules.

## Command line tool

`cli.js` runs the same search from a terminal using Node.js 22+ and your own GitHub personal access token. Requests count against your token's allowance (5,000 an hour and 30 searches a minute) instead of the site's anonymous 60 an hour and 10 searches a minute.

```sh
export GITHUB_TOKEN=ghp_xxx         # Linux/macOS
$env:GITHUB_TOKEN = 'ghp_xxx'       # Windows PowerShell

node bin/firstcontrib.js octocat --days 30 --beginner
node bin/firstcontrib.js octocat --beginner --json | jq .issues
npm link                            # optional: puts firstcontrib on your PATH
```

```
Usage: firstcontrib <username> [options]

  -d, --days <n>      Only include issues created in the last n days (default: 7)
  -b, --beginner      Only include beginner-friendly issues
      --json          Print results as JSON
  -t, --token <pat>   GitHub personal access token
  -h, --help          Show help
      --version       Show the version
```

The token comes from `--token`, then `GITHUB_TOKEN`, then `GH_TOKEN`. Prefer the environment variables: `--token` can be saved in shell history and process lists. Tokens are never printed. Create one at <https://github.com/settings/tokens>; classic tokens with no scopes work for public repositories, and fine-grained tokens need read access to the repositories you search.

The CLI searches the same data as the site: open issues created in the chosen range across the 100 most recently starred repositories, newest first, at most the newest 100. `--beginner` uses the same beginner-friendly labels. Exit codes are `0` for success, `1` for GitHub or network errors and `2` for invalid usage; errors and hints go to stderr. `npm run cli -- <username>` works too.

## Deploy

GitHub Pages serves the `master` branch as is. Push to `master` and the site updates.

## Contributing

Issues and pull requests are welcome. Run `npm test` before you open a PR.

## License

[Mozilla Public License 2.0](LICENSE)
