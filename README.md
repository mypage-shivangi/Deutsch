# Deutsch-Heft

Personal German notebook. One markdown file per day in `content/`, auto-built on every Vercel deploy.

## Add a day
Create `content/YYYY-MM-DD-topic.md`:

    ---
    title: Daily German
    date: 2026-12-10
    topic: A1-A2
    ---
    ## Group heading
    > optional grammar note

    Q: German question | English
    A: German answer | English | optional note
    R: optional reaction | English

A blank line starts a new exchange. Commit it and Vercel redeploys.

## Run locally
    node build.js && npx serve public

## Chat tab: environment variables (Vercel > Settings > Environment Variables)
| Name | Purpose |
|---|---|
| GEMINI_API_KEY | Google AI Studio key |
| APP_PASSPHRASE | Passphrase you type in the Chat tab (blocks strangers) |
| GITHUB_TOKEN | Fine-grained token, this repo only, Contents: read and write |
| GITHUB_REPO | `owner/repo-name` |
| GITHUB_BRANCH | optional, default `main` |
| GITHUB_CONTENT_DIR | optional, default `content` (set e.g. `deutsch-heft/content` if the project sits in a subfolder) |
| GEMINI_MODEL | optional, default `gemini-3.1-flash-lite` |

Redeploy after changing environment variables.
