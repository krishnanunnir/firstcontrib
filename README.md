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
github.js    the two GitHub API calls and the result mapping
test/        node:test tests
```

## Run it locally

```sh
npm start   # serves the folder at http://localhost:3000
npm test    # needs Node.js 22+
```

Any static file server works: the page is plain HTML, CSS and ES modules.

## Deploy

GitHub Pages serves the `master` branch as is. Push to `master` and the site updates.

## Contributing

Issues and pull requests are welcome. Run `npm test` before you open a PR.

## License

[Mozilla Public License 2.0](LICENSE)
