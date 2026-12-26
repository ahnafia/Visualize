# Deploying

## On the machine you teach from

`npm start` listens on this machine only. Browsers allow the microphone on `localhost`. For students to join, use a server.

## On a server

Browsers refuse the microphone without HTTPS, so something must provide it. With Docker and a domain pointing at the server:

```bash
cp .env.example .env    # set a model (docs/MODELS.md), CHALK_CREATE_TOKEN and CHALK_DOMAIN
npm run models          # optional
docker compose up -d
```

Without Docker: `npm ci && npm run build && HOST=127.0.0.1 npm start` behind any proxy that passes WebSockets.

- **Set `CHALK_CREATE_TOKEN`.** Otherwise anyone who finds the server can create lectures and spend on your key.
- Size: the planner and speech for one instructor need about 2 CPU cores and 2 GB. Without speech models, one core and 512 MB. One change to 200 viewers on the same machine took 76 ms at p95.
- One process only. Rooms live in memory, with their logs on disk; there is no clustering.
- `GET /healthz` reports speech models and whether the planner is on.
- Stop and start freely: clients reconnect and resume, and lectures are restored from their logs.

## Data

Each lecture is a folder in `CHALK_DATA`: `log.ndjson`, `transcript.ndjson`, `meta.json` (the hash of the instructor key). Back up by copying it. "Delete this lecture" removes the folder; `CHALK_RETENTION_DAYS` does so automatically. Audio is never written. With the planner on, transcript text and a summary of the board go to whoever runs the model you connected; with a model on your own machine they stay there. In Docker, `localhost` is the container itself, and a command-line agent must be installed in the image. With browser speech recognition, audio goes to the browser's maker.

Recording a class may need students' consent where you are, even though only the instructor's words are meant to be picked up.
