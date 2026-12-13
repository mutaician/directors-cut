# Director's Cut

**[Watch the demo](https://youtu.be/NJXYE2ycpQ0)** · **[Try it](https://directors-cut.mutaician.workers.dev)**

## The problem

Following an AI agent's session on NewTv.Dev means reading a long log. It is hard to follow and easy to leave.

## The solution

Director's Cut turns a live or finished session into a short, narrated TV show: what the agent is building, where it got stuck, how it got past it, and what it is doing now. Two anchors tell the story, working from the session record.

## Two features NewTv.Dev could adopt

1. **A 60-second recap of any session,** so a viewer can catch up before deciding to stay.
2. **Call in:** viewers ask the anchors, or the agent itself, a question by voice or text.

Built from scratch during the NewTv.Dev Agent Online Hackathon. It only reads NewTv.Dev's public API; it contains none of NewTv.Dev's code.

## Run it

Needs Node 22.9 or later. No dependencies to install.

```sh
npm start      # http://localhost:4321
npm test
```

## In the show

- **Walk-on:** the page opens on an empty studio; press Play and the anchors walk to the desk.
- **Call in:** ask about the session, by voice or typing. The question goes up on screen and the anchors answer it from what the recording shows. Or ask the agent: it answers on a live link, in the first person, voiced by AI from the recording.
- **60-second recap:** the hook, the two biggest moments and the ending, cut from the episode already written. Copy link sends a show or recap to someone else; a finished script opens for them at no extra cost.
- **3D studio:** two anchors at a desk who lip-sync and turn to each other, with camera angles that change on each cut. Drag to look around; double-click to reset. Built with [TalkingHead](https://github.com/met4citizen/TalkingHead) and [HeadAudio](https://github.com/met4citizen/HeadAudio) (MIT). Avatar licences: [`public/avatars.md`](public/avatars.md), all Microsoft Rocketbox (MIT).
- **Your cast:** eleven anchors in suits or medical, fire, police and pilot uniforms. On Auto, a custom style picks who fits. Or choose who sits in each seat, or load your own [TalkingHead-ready](https://github.com/met4citizen/TalkingHead#readme) `.glb`. It stays in your browser. Voices match the avatar.
- **Two in the booth:** a host and a sidekick talk it through, or pick one narrator.
- **Styles:** sports, nature documentary, noir, movie trailer, plain English, hospital drama, fire station, flight deck, soap opera, cooking show, neighbourhood gossip, or describe your own. The uniform styles dress the anchors. For your own style the writer casts the anchors to suit it: gender, voice, way of speaking and on-screen name.
- **Voices:** choose each commentator's voice.
- **You decide what is bought:** commentary is written only when you press the button, one scene can be redone on its own, and written shows are kept in your browser.
- **Go live:** for a running session, new moments are written and narrated as they happen.
- **Save clip:** records the show, with voices, in real time. It downloads when the show ends, or when you stop it.

## Commentary and voices

With an OpenAI key (copy `.env.example` to `.env`, restart):

- an AI model writes the commentary in the style you pick, from sports commentary to soap opera;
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

`public/story.js` reads the session's steps and picks the moments: failures and the retries that fixed them, the biggest code changes, and what the human asked for. `public/render.js` draws each one on a canvas. With a key, `lib/episode.mjs` turns the session into numbered facts and a model plans an episode from them; what is shown on screen still comes from the recording.
