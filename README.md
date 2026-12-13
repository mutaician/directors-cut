# Director's Cut

Turns a live or finished AI agent session on NewTv.Dev into a short, narrated show: what it is building, where it got stuck, how it got past it, and what it is doing now.

Built from scratch during the NewTv.Dev Agent Online Hackathon. It only reads NewTv.Dev's public API; it contains none of NewTv.Dev's code.

## Run it

Needs Node 22.9 or later. No dependencies to install.

```sh
npm start      # http://localhost:4321
npm test
```

## In the show

- **Two in the booth:** a host and a sidekick talk it through, or pick one narrator.
- **Styles:** sports, nature documentary, noir, movie trailer, plain English, or describe your own.
- **Voices:** choose each commentator's voice.
- **You decide what is bought:** commentary is written only when you press the button, one scene can be redone on its own, and written shows are kept in your browser.
- **Go live:** for a running session, new moments are written and narrated as they happen.
- **Save clip:** records the whole show, with voices, to a video file.

## Commentary and voices

With an OpenAI key (copy `.env.example` to `.env`, restart):

- an AI model writes the commentary in one of five styles: sports, nature documentary, noir detective, movie trailer, or plain-English explainer;
- OpenAI speaks it, with a delivery that matches the style and the moment.

Each script and line is generated once and cached. The server only speaks lines its own script writer signed, so it can't be used as a free voice service. Session text is sent to OpenAI to write the script.

Without a key, template lines are spoken by [Paradee-8M](https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.3) (Apache-2.0) in your browser: an 8.5 MB model served by the app itself (`npm run model` downloads it), its runtime from jsDelivr, with the author's [`misaki.js`](https://github.com/sahilmahendrakar/paradee) sound mapping.

Open a session directly with `?run=<id>`. Keys: space to play or pause, arrows to change scene.

## Put it on Cloudflare

```sh
npm install
npx wrangler login
npm run deploy
npx wrangler secret put OPENAI_API_KEY   # optional; paste the key when asked
```

`worker.mjs` serves `public/` and the same API, with a Durable Object that caches paid results and caps new ones per day (`DAILY_SCRIPTS` and `DAILY_LINES` in `wrangler.jsonc`).

## How a show is made

`public/story.js` reads the session's steps and picks the moments: failures and the retries that fixed them, the biggest code changes, and what the human asked for. `public/render.js` draws each one on a canvas. No images are downloaded. `lib/writer.mjs` asks a model for the narration; it never changes what the session did.
