# Poetrem

Poetrem is a small Express app for publishing and sharing poems.

## Run locally

```bash
npm install
npm start
```

For local admin access, plain `npm start` uses the development key
`local-admin-key`. Render production requires the `ADMIN_KEY` environment
variable.

Then open <http://localhost:3000>.

The app stores poems in `data/poems.json`. This file is intentionally tracked so
the starter content is available after deployment. Render's filesystem is
ephemeral, so use a persistent database before relying on production writes.

## Deploy to Render

Push the repository to GitHub or GitLab and create a Render web service from
the repository. Render can use the included `render.yaml`, or use these values:

- Build command: `npm ci`
- Start command: `npm start`
- Health check path: `/api/health`

In Render, add the environment variable `ADMIN_KEY` with a long, random value
before opening `admin.html`. Do not commit the key to GitHub. The public reader
works without it; admin list/create/update/delete endpoints require it.
