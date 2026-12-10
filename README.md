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
