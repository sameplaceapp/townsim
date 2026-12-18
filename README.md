# Willowbrook - TownSim

A browser-based pixel-art town life simulator where 12 AI-driven characters live autonomously -- working, eating, socializing, forming relationships, falling in love, starting rivalries, and spreading gossip. Powered by any OpenAI-compatible LLM.

![Node.js](https://img.shields.io/badge/Node.js-20+-green)
![Docker](https://img.shields.io/badge/Docker-Ready-blue)
![License](https://img.shields.io/badge/License-MIT-yellow)

## What Is This?

Willowbrook is a tiny pixel village that lives on its own. 12 characters with distinct personalities follow daily routines -- baking bread, hammering at the smithy, fishing at the docks -- but the magic happens when an LLM drives their social decisions. Characters chat, flirt, argue, gossip, confess feelings, and storm off. A Drama Engine tracks storylines like love triangles and rivalries, escalating tension until something dramatic happens.

You watch it unfold like a soap opera you can't stop watching.

### Characters

| Name | Job | Personality |
|------|-----|-------------|
| Alice | Baker | Cheerful, hardworking, gossip |
| Bob | Blacksmith | Quiet, hardworking, kind |
| Carol | Herbalist | Kind, cautious, devout |
| Dave | Shopkeeper | Grumpy, practical, gossip |
| Emma | Barmaid | Cheerful, flirtatious, adventurous |
| Frank | Farmer | Hardworking, humble, quiet |
| Grace | Priest | Devout, kind, cautious |
| Henry | Carpenter | Practical, ambitious, grumpy |
| Ivy | Artist | Artistic, adventurous, flirtatious |
| Jack | Guard | Cautious, quiet, practical |
| Kate | Teacher | Kind, hardworking, ambitious |
| Leo | Fisherman | Lazy, cheerful, adventurous |

## Features

**Drama Engine** -- Tracks storylines (love triangles, rivalries, grudges, secret keepers, forbidden friendships) through lifecycle phases. Stories may build toward a climax or fade quietly. Gossip propagates through the social network.

**35 Action Types** -- Beyond basics (eat, sleep, work), characters can confess, comfort, confront, gossip, dance, sing, cry, laugh, celebrate, storm off, craft, fish, garden, explore, stargaze, and more.

**Multi-Dimensional Relationships** -- Four axes (affection, trust, attraction, respect) instead of a flat number. Characters develop crushes, rivalries, and deep bonds over time.

**Token-Optimized LLM** -- Compressed prompt format (~50 tokens per character query), batched decisions (up to 6 per API call), situation caching, and rule-based fallbacks. Runs affordably on free/cheap models.

**Visual** -- A hand-crafted procedural pixel-art world: timber-framed cottages with shaded roofs, glowing windows, and chimney smoke; a cobblestone town square with an animated fountain; a pier and bobbing rowboat on the lake; forests, crops, and flower beds. Smooth day/night color grading with street lamps, firefly-filled nights, drifting cloud shadows, and sparkling water. Characters are animated pixel sprites with hair, outfits, and job hats (guard helmets, straw hats, baker's toques), plus speech bubbles and emoji reactions. Mouse-wheel zoom lets you swoop from a town overview down to a single conversation.

## Quick Start

### Prerequisites

- Node.js 20+
- An OpenAI-compatible LLM endpoint (OpenRouter, Ollama, OpenAI, etc.)

### Run Locally

```bash
git clone https://github.com/YOUR_USERNAME/townsim.git
cd townsim
npm install
cp .env.example .env
# Edit .env with your LLM credentials
npm start
```

Open http://localhost:3000 on the Docker host. Compose binds only to loopback by default. The simulation continues without a browser while the container is running.

### Run with Docker

```bash
cp .env.example .env
# Edit .env with your LLM credentials
docker compose up --build
```

### Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `LLM_BASE_URL` | OpenAI-compatible API endpoint | `https://openrouter.ai/api/v1` |
| `LLM_MODEL` | Model identifier | `nvidia/nemotron-3-nano-30b-a3b:free` |
| `LLM_API_KEY` | API key (leave empty for local models) | `sk-...` |
| `LLM_API_KEY_FILE` | File containing an API key; takes precedence over `LLM_API_KEY` | `/run/secrets/openrouter_api_key` |
| `LLM_DAILY_LIMIT` | Maximum outgoing AI attempts per UTC day, including retries; 0 disables AI | `0` |
| `PORT` | Server port | `3000` |
| `NODE_ENV` | Environment | `production` |

### LLM Provider Examples

**OpenRouter (free models available):**
```
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=nvidia/nemotron-3-nano-30b-a3b:free
LLM_API_KEY=sk-or-v1-...
```

**Ollama (local, free):**
```
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=llama3
LLM_API_KEY=
```

**OpenAI:**
```
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
LLM_API_KEY=sk-...
```

**No LLM (rule-based fallback):**
Leave `LLM_BASE_URL` empty or set `LLM_DAILY_LIMIT=0` (the default). Characters will still follow schedules, satisfy needs, and have basic social interactions driven by personality and relationship data.

## Controls

| Key | Action |
|-----|--------|
| `Space` | Pause / Resume |
| `1` | Normal speed (1x) |
| `2` | Fast (2x) |
| `3` | Fastest (5x) |
| `C` | Toggle character panel |
| `E` | Toggle event feed |
| `F` | Follow selected character |
| `Tab` | Cycle to next character |
| `Escape` | Deselect / close |
| Click character | Select and view details |
| Drag canvas | Pan the camera |
| `W/A/S/D` | Pan camera |
| Mouse wheel / pinch | Zoom in and out (toward cursor) |
| `+` / `-` | Zoom in and out |

## Architecture

```
townsim/
├── config/
│   ├── default.json          # Tick speed, LLM settings, need decay rates
│   ├── town.json             # Town map: 60x40 grid, 24 buildings
│   └── characters.json       # 12 characters with personalities
├── server/
│   ├── index.js              # Express + WebSocket entry point
│   ├── simulation/
│   │   ├── engine.js         # Core simulation loop (50s at 1×)
│   │   ├── world.js          # World state, grid, buildings
│   │   ├── character.js      # Character class with needs, mood, memory
│   │   ├── actions.js        # 35 action types + execution
│   │   ├── needs.js          # Need decay + critical thresholds
│   │   ├── pathfinding.js    # A* on tile grid
│   │   ├── scheduler.js      # Decision point gating
│   │   ├── interactions.js   # 4D relationship updates
│   │   └── dramaEngine.js    # Storyline tracking, gossip, tension
│   ├── llm/
│   │   ├── client.js         # OpenAI-compatible HTTP client
│   │   ├── promptBuilder.js  # Compressed prompt construction
│   │   ├── responseParser.js # Parse LLM responses into actions
│   │   ├── batcher.js        # Batch decisions + fallback AI
│   │   └── cache.js          # Situation caching
│   ├── api/
│   │   ├── routes.js         # REST API endpoints
│   │   └── websocket.js      # Real-time state push
│   └── persistence/
│       └── stateManager.js   # Atomic save/load to JSON
├── public/
│   ├── index.html            # Game UI layout
│   ├── css/style.css         # Storybook Village theme
│   └── js/
│       ├── main.js           # App init + game loop
│       ├── renderer.js       # Dual-canvas pixel art rendering
│       ├── camera.js         # Viewport with smooth scrolling
│       ├── ui.js             # Panels, roster, detail cards
│       ├── notifications.js  # Toast alerts + event classification
│       ├── input.js          # Mouse, keyboard, touch
│       └── interpolation.js  # Smooth character movement
├── Dockerfile
├── docker-compose.yml
└── data/                     # Persisted state (gitignored)
```

## How It Works

### Tick Cycle (every 50 seconds at 1×)

1. Advance the authoritative world clock continuously (one in-game minute every five seconds at 1×); the main simulation updates every ten in-game minutes
2. Decay character needs (hunger, energy, social, fun, hygiene)
3. Execute current actions (walk, eat, work, chat, etc.)
4. Check critical needs -- auto-eat if starving, auto-sleep if exhausted
5. Fire schedule-driven actions (go to work, lunch break, go home)
6. Update Drama Engine (storylines, tension, gossip)
7. Detect decision points -- which characters need LLM guidance?
8. Batch LLM call with compressed prompts
9. Parse responses into actions, speech, thoughts, emotions
10. Update relationships from social interactions
11. Auto-save state
12. Push state diff to all connected browsers via WebSocket

### Token Optimization

The LLM integration uses a 4-layer strategy to minimize API costs:

1. **Avoid calls** (~60% eliminated) -- Rule-based need satisfaction and schedule-driven routines don't need LLM
2. **Batch decisions** (~3-4x reduction) -- Up to 6 character decisions per API call
3. **Compressed encoding** (~50 tokens per query) -- Abbreviated traits, single-letter need codes, compact relationship info
4. **Situation caching** (~10-20% additional) -- Same situation within 50 ticks reuses cached decision

Prompt format:
```
[Q1]alice,baker,chf.hw.gsp|h3e7s5f4|bakery|near:bob(fr6)|mr|mood:happy|drama:crush_on_bob
[A1]ACT:chat,bob|SAY:Morning Bob!|THINK:He looks nice today|EMO:happy
```

### Drama pacing and quick simulation

The `drama` section of `config/default.json` controls significant events without affecting routine actions:

| Setting | Default | Meaning |
|---------|---------|---------|
| `eventChance` | `0.12` | Overall probability multiplier for an eligible major opportunity. |
| `conflictFrequency` | `0.4` | Multiplier for conflict and rivalry opportunities. |
| `romanceFrequency` | `0.5` | Multiplier for romantic opportunities. |
| `cooldownHours` | `18` | Minimum simulated hours before a character can participate in another major development. |

The first three values range from 0 to 1 and are multiplied together as appropriate; personality can adjust the result. They are probabilities per eligible opportunity, not guaranteed events per day. The cooldown uses the in-game clock, survives saves, and scales naturally with the speed controls. Existing saves without cooldown data remain compatible. Ordinary conversation, work, and needs continue with AI disabled.

To inspect pacing without waiting for real-time days, run this from the project root:

```bash
node scripts/drama-sim.js . 14 10 normal
node scripts/drama-sim.js . 14 10 social
```

These commands simulate 14 days for each of 10 fixed seeds without reading or writing your saved world or contacting an LLM. `normal` uses the starting town; `social` starts with established attraction and friction to exercise eligible opportunities. The output counts flirt, confess, argue and confront interactions, new storylines, climaxes, and days without those events. It is a repeatable diagnostic rather than a prediction for every saved town.

`simulationErrors` reports caught decision-processing errors. In the reference fresh-town run, two came from an existing pathfinding edge case even though no LLM was enabled; the affected decisions fell back to idle. Movement code is unchanged by the drama-pacing feature.

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/state` | Full world state |
| GET | `/api/characters` | All character summaries |
| GET | `/api/character/:id` | Single character detail |
| GET | `/api/log` | Activity log |
| GET | `/api/config` | Server config (API key masked) |
| GET | `/api/stats` | Uptime, LLM usage, drama state |
| GET | `/api/drama` | Drama engine state |
| POST | `/api/speed` | Set simulation speed `{ speed: 1-5 }` |
| POST | `/api/pause` | Toggle pause |

## Raspberry Pi deployment with GHCR

The Pi only needs Docker, Docker Compose, the deployment Compose file, and optional settings; it does not need the repository or Node.js. The workflow in `.github/workflows/publish-image.yml` tests the code and publishes a `linux/arm64` image to `ghcr.io/<owner>/<repository>` on pushes to `main`. It also supports manual runs on `main`. Each successful run publishes `latest` and `sha-<full-commit-sha>` tags. It does not contact or update the Pi. Changes on `dev` do not publish an image until they are deliberately promoted to `main`.

### First deployment

1. On GitHub, make sure the workflow has run successfully on `main` and note the package's visibility. The first image is not available until that happens. The package owner must allow the repository's Actions workflow to write packages.
2. On the Pi, create a directory for deployment configuration. Copy only `docker-compose.ghcr.yml` into it from GitHub (download it through GitHub or transfer it from another machine). No repository checkout is needed:

   ```bash
   mkdir -p ~/willowbrook
   cd ~/willowbrook
   # Place docker-compose.ghcr.yml in this directory.
   ```

3. If the GHCR package is private, authenticate once on the Pi with `docker login ghcr.io -u YOUR_GITHUB_USERNAME` and enter a GitHub personal access token when prompted. A classic token needs `read:packages`, and its account must have access to the package; organization SSO authorization may also be required. Do not put the token in the Compose file, `.env`, or shell command history. Public packages do not require login.
4. The container listens on port 3000, and the stable named volume is `willowbrook-data`. The default host binding is loopback only. Create or edit `.env` in this directory to select your image; the other settings are optional:

   ```dotenv
   WILLOWBROOK_IMAGE=ghcr.io/sameplaceapp/townsim:latest
   WILLOWBROOK_BIND_ADDRESS=<private-ip-of-pi>
   WILLOWBROOK_VOLUME_NAME=<existing-volume-name>
   OPENROUTER_SECRET_FILE=/home/<pi-user>/.config/willowbrook/openrouter_api_key
   ```

   Replace the example image with your own lowercase GHCR owner and repository if using another fork. Replace the other placeholders with real values, or omit the optional bind address and volume lines. `OPENROUTER_SECRET_FILE` is required and must be an absolute path outside the repository; create the file as described below before starting Compose. To discover the Pi's addresses, run `hostname -I` and select its private LAN address. This is deployment configuration, not a hard-coded address in the app. Keep the app on a trusted LAN; do not bind it to a public interface or add public router forwarding. The app has no login.
5. **If you already have a world**, find the actual volume mounted at `/app/data` before starting the new Compose setup. For example, identify the existing container with `docker ps -a`, then run:

   ```bash
   docker inspect <existing-container> --format '{{range .Mounts}}{{println .Name .Destination}}{{end}}'
   ```

   Set `WILLOWBROOK_VOLUME_NAME` to the volume name shown beside `/app/data` in `.env`. A new directory or Compose project can otherwise select a different volume and appear to start a fresh world. Back up the existing volume first. Never remove or overwrite it to test a migration.
6. Create the protected secret file and configure OpenRouter as described below, then pull the finished image and start it:

   ```bash
   docker compose -f docker-compose.ghcr.yml pull
   docker compose -f docker-compose.ghcr.yml up -d --no-build
   ```

   Open the Pi's configured address on port 3000, and check `docker compose -f docker-compose.ghcr.yml logs --tail=50` if needed. Compose restarts the container unless it was explicitly stopped. The named volume holds `/app/data/state.json`, its backup, and the AI request counter across container replacement.

### OpenRouter secret on the Pi

Keep the key on the Pi, outside the repository and image. On the Pi, create a private directory and enter the key at the hidden prompt (this replaces that secret file if it already exists):

```bash
install -d -m 700 "$HOME/.config/willowbrook"
read -r -s -p 'OpenRouter API key: ' willowbrook_key; printf '\n'
(umask 077; printf '%s\n' "$willowbrook_key" > "$HOME/.config/willowbrook/openrouter_api_key")
unset willowbrook_key
chmod 600 "$HOME/.config/willowbrook/openrouter_api_key"
```

Set `OPENROUTER_SECRET_FILE` in the deployment `.env` to the **absolute** path printed by `printf '%s\n' "$HOME/.config/willowbrook/openrouter_api_key"`. Add these non-secret settings, choosing an available OpenRouter model and your desired limit:

```dotenv
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=nvidia/nemotron-3-nano-30b-a3b:free
LLM_DAILY_LIMIT=20
```

`LLM_DAILY_LIMIT=0` disables AI requests; a positive limit is required. The limit counts attempts, including retries, per UTC day. OpenRouter usage may incur charges depending on the model and account. The GHCR Compose file mounts the secret at `/run/secrets/openrouter_api_key`; it does not pass the key value in an environment variable. Compose file-backed secrets use host file permissions, so the container process must be able to read the file. A missing or unreadable configured secret causes startup to fail clearly. Restart the container to load a changed key.

To run without any AI provider, create the required secret file empty (only if it does not already exist) and keep `LLM_DAILY_LIMIT=0` and `LLM_BASE_URL` unset:

```bash
install -d -m 700 "$HOME/.config/willowbrook"
if [ ! -e "$HOME/.config/willowbrook/openrouter_api_key" ]; then
  (umask 077; : > "$HOME/.config/willowbrook/openrouter_api_key")
fi
```

Set `OPENROUTER_SECRET_FILE` to its absolute path in `.env` as above. An empty key file is supported for this rule-based mode.

After the change is released on `main` and its GHCR build succeeds, replace the Pi's deployment Compose file with the new version, then run the pull and `up -d --no-build` commands above from the deployment directory. This recreates the container while keeping the configured world-data volume. If GHCR is private, authenticate as described above before pulling.

To check connectivity, open `http://<pi-address>:3000/api/stats` from a device that can reach the app. `aiBudget.enabled` indicates a configured provider, and `aiBudget.model` identifies the configured model. `aiBudget.used` is the number of reserved attempts for the current **UTC day**, including failed attempts and retries; it survives restarts. The `llmCalls` and token counters count successful responses **since the server started**, and reset on restart. OpenRouter can report usage even when a request times out before the application receives its response.

`aiBudget.diagnostics` gives process-local attempt, response and failure counts and the time and category of the most recent failure. A failure can be `timeout`, `connection_error`, `http_error` (with HTTP status), `provider_error`, or `invalid_response`. Under `decisions`, `parsed` counts valid suggestions, `reused` counts suggestions selected for the simulation, `applied` counts those assigned after normal safety checks, `rejected` counts those replaced by a safety fallback, and `discarded` counts replies or suggestions rejected as stale or unsuitable. `lastResponse` says whether the latest response was parsed, unusable or stale. These diagnostics contain no API key, prompt or response content. `fallbackReason` describes the current budget or cooldown state, which can differ from the earlier failure that caused it. Diagnostics reset when the server restarts; the daily budget does not.

The default provider timeout is 90 seconds. A decision may be reused only within 12 simulation ticks (two in-game hours) and while its location, nearby residents, needs, mood and time phase still match; social targets must remain reachable. These limits also apply at accelerated speeds, so particularly slow responses may still be discarded.

Routine activities, movement, greetings and ordinary conversations use local rules and do not request AI. AI is optional for a consequential exchange in an active storyline only when an eligible pair is together and the storyline contains an actual significant interaction. Each storyline phase is requested at most once, with at least 12 in-game hours between requests across the town. These markers are saved with the world; an abrupt stop before the next save can lose a recent marker. Some worlds may therefore make no AI requests for extended periods. The model receives the relevant storyline and relationship context, and routine actions in its response are discarded.

One storyline request can still produce up to three provider attempts in quick succession if errors occur; each attempt counts against that world's daily limit.

Each independently deployed world enforces its own daily attempt limit; separate worlds using one OpenRouter key do not share an account-wide limit. Do not run multiple Willowbrook processes against the same world-data volume: their in-memory budget counters are not coordinated and may undercount attempts. Use a provider-side limit when an account-wide cap is needed.

### Update and rollback

The Pi updates only when you run these commands. Before an update, record the currently running image's digest and back up the volume. To find the digest of the running container's image:

```bash
docker image inspect "$(docker inspect "$(docker compose -f docker-compose.ghcr.yml ps -q townsim)" --format '{{.Image}}')" --format '{{json .RepoDigests}}'
```

Save the `ghcr.io/...@sha256:...` value for rollback. If the list is empty, record the image's digest from its GHCR package page instead. In the deployment directory, with `WILLOWBROOK_IMAGE` set to the desired image in `.env`:

```bash
docker compose -f docker-compose.ghcr.yml pull
docker compose -f docker-compose.ghcr.yml up -d --no-build
```

For rollback, set `WILLOWBROOK_IMAGE` in `.env` to a previously published full commit tag, `ghcr.io/<owner>/<repository>:sha-<full-commit-sha>`, or a previously recorded `ghcr.io/<owner>/<repository>@sha256:<manifest-digest>`, then run the same two commands. Commit tags identify workflow runs but can be moved if an image is rebuilt; a recorded manifest digest identifies the exact image. GHCR must still retain that tag or digest. An older application may not understand data written by a newer version: preserve a separate backup before changing versions and do not overwrite the existing volume to test a rollback.

To reclaim disk space, `docker image prune` removes dangling images after confirmation and does not remove volumes. It may remove a locally cached untagged image useful for rollback, so retain the desired rollback tag or digest in GHCR. To remove a specific old image, inspect `docker image ls` and use `docker image rm <image-reference>` only after confirming it is not needed. Avoid `docker compose down -v`, volume pruning, and `docker system prune --volumes`: those can delete world data.

## License

MIT

### World saves and AI budget

World state and the AI request counter are stored in `data/` (or the Docker volume). Snapshots are written atomically with a previous backup; if both are unreadable, startup stops rather than replacing the world. Back up this data before upgrading. AI calls run in the background, use a UTC daily attempt limit, and are disabled by default. Configure `LLM_BASE_URL`, `LLM_MODEL`, a key if required, and a positive `LLM_DAILY_LIMIT` to enable them. For GHCR deployments, use the secret file instructions above; for local development, `LLM_API_KEY` is supported when `LLM_API_KEY_FILE` is unset. The simulation uses rule-based decisions immediately; recent AI results are reused only if the situation matches. After a provider failure, requests pause for one minute. Usage and fallback status are visible in `/api/stats`.

### Checking autonomous progression

Run `node --test test/autonomous-progression.test.js` from the repository to simulate 207 days with AI disabled. The test uses a temporary world, saves and reloads it halfway through, and checks for storylines, partnerships, shared homes, marriages and births. It does not read or change a real world. Outcomes in other worlds vary with their residents and simulated history.

Existing saves retain their residents, ages, relationships and history; the updated rules apply to future interactions. The simulation does not guarantee a birth in an older town: existing age limits, compatible partners, housing and family preferences still apply. In particular, a town whose eligible residents have passed childbearing age may need a separate population-recovery feature.

### Resource inventories

Each world has a shared `village:willowbrook` inventory with capacity for 1,000 total units of food, wood and stone. New worlds and older saves without inventories begin with zero units. The Town Statistics panel shows current totals when opened or refreshed. Resource data is part of the existing world snapshot and its `.bak` copy; this branch does not provide a browser backup/export feature, so back up the world volume as usual.

Farmers working at the farm and fishermen working at the docks produce one food per 60 in-game minutes of actual work, up to four units per job per simulation day. This daily limit is a simple renewable supply; output also stops when shared storage is full. Rates and limits are configurable under `production.jobs` in `config/default.json` for the application build. Other jobs do not produce resources yet; there is no supported wood-gathering or stone-gathering activity in the current map. Town Statistics shows today's output by job.

Food units represent bulk supplies: by default, opening one unit supplies 48 meals. When a resident begins an eating action, food moves from the village warehouse into a finite shared pantry as needed; one portion is used once per eating action. The existing hunger recovery applies only when a meal is available. An empty pantry and warehouse cause unmet meals rather than free food; workers can still produce during a shortage. Town Statistics shows open portions, meals served, unmet meals and units moved today. The API also reports shortage and pantry-capacity reasons. Three consecutive days with at least three attempts and at least half unmet record a single shortage event; a sufficiently successful day records recovery.

`foodEconomy.portionsPerUnit` and `foodEconomy.transferBatch` in `config/default.json` configure new worlds. The portions-per-unit value is saved with each world so a later configuration change does not reinterpret an open unit. Balancing is an approximation, not a guarantee of future stability as population and work patterns change. No food is granted automatically when stores are empty.

Infants remain outside this accounting because the existing needs system does not process infant eating. During shortages, normal hunger remains high; the existing simulation does not add starvation or disease. Food production can continue during shortages even when a worker is hungry, subject to their existing work, location and energy requirements.

For a safe food and shortage demonstration, run `node scripts/food-economy-demo.js` in a separate checkout or Codespace. It creates a temporary world configured with one portion per food unit, produces one unit, transfers and serves it, then shows a second resident unable to eat. It saves and reloads the result before deleting the temporary world. Normal worlds use the configured default of 48 portions per unit.

To verify work and restart behavior without touching a real world, run `node scripts/production-demo.js` in a separate checkout or Codespace. It places two workers at their existing workplaces in a temporary world, saves after 50 minutes of work, reloads, completes the work and reloads again. The output should show food increasing from 0 to 2, one contributed by each job, and remaining at 2 after restart. The temporary world is removed automatically.

Simulation code can create additional finite-capacity inventories using stable owner IDs such as `building:bakery` or `settlement:other`, then use `add`, `remove`, `transfer`, `available` and `hasCapacity` on `engine.inventories`. Quantities are positive safe whole numbers and failed transfers leave both inventories untouched. Mutations may supply a unique transaction ID to reject duplicate successful transactions, including after a saved-world restart. Transaction IDs are retained in the world snapshot and grow with use. Operations are synchronous within one server process; multiple server processes must not modify the same world volume.

For a safe demonstration, run `node scripts/inventory-demo.js` in a separate checkout or Codespace. It creates a temporary world, adds and transfers food, tests a rejected over-capacity transfer and duplicate, reloads the snapshot, prints the results, and removes the temporary world. It does not read or write your running town.

### Property ownership

Buildings store their current ownership and transfer history in the existing world snapshot. The original map names an individual owner for each founding residence. Their original acquisition dates are unknown. The chapel, square, school, guard post and docks initialize as community property. Other buildings without existing owners remain unowned. Employment and occupancy do not imply ownership.

Character profiles show the residence owner and the properties owned by that character. Owner names open the existing character profile. `GET /api/building/<id>/ownership` returns the current owner and transfer history. Add `?limit=5` for the five most recent changes (allowed range 1–100). The server-side `engine.propertyOwnership.transfer(buildingId, owner, transactionId)` operation accepts a living individual (`{type:'individual',id:'alice'}`), the community (`{type:'community',id:'village:willowbrook'}`), or `null` for unowned property. It records a permanent history event and immediately saves the world. A failed save rolls back the in-memory change and event. Supplying a stable transaction ID prevents duplicate transfers. The observer has read-only access.

Run `node scripts/property-demo.js` in a separate checkout or Codespace to create a temporary world, transfer Alice's house to Bob, verify Alice remains an occupant, and reload the saved ownership and history. The temporary world is removed automatically.

### Property inheritance

When an individual owner dies, one living heir receives all their buildings. The first eligible group wins.

1. The spouse recorded at death, including a separated spouse until divorce.
2. Biological children.
3. Biological grandchildren, including through a deceased child.
4. Biological parents.
5. Biological siblings, including half-siblings.
6. The community if nobody qualifies.

The earliest birth year and day win within a group. Exact ties go to the first stable character ID in ascending string order. Former spouses, unmarried partners and step-relatives have no priority through those ties. Minors may inherit. Ownership does not move occupants, change jobs or override the existing caregiver rules. Only the buildings pass to the heir.

The normal autosave or shutdown snapshot includes the death, the archived resident's `estateProcessedAt` date, all titles and one permanent `property_transferred` event per inherited building. Each event has the `inheritance` milestone and a stable ID derived from the death and building. It can appear in **While you were away**. Open **History → Property → Apply filters** and select an inheritance to see the relationship, current owner and up to five recent ownership changes. Select a resident's name to inspect their profile.

**Upgrading an older world** settles buildings still held by known deceased residents once, using living heirs at load time and the spouse recorded at death. Transfers use the current simulation date. Existing events keep their original timestamps. Unresolved owner IDs with no recorded death stay unchanged. Keep a backup of the world before upgrading.

For a disposable three-generation check, run `node scripts/inheritance-demo.js` after `npm ci`. The demo sets two guaranteed birthday deaths in a temporary world with AI disabled. Alice's house passes to Carol, then to Leo, then to Jack. Grace stays in her home as its ownership changes. The demo checks two restarts for duplicate events and removes the temporary world.

To inspect the first transfer in Chromium, run the following in a separate development checkout.

```sh
fixture="$(mktemp -d)/family.json"
node scripts/family-demo.js create "$fixture"
node scripts/family-demo.js serve "$fixture"
```

Open `http://127.0.0.1:3017` and use the Property filter in History. The Day 5 entry should show Carol inheriting Alice's house. Open Carol's profile to check **Property owned**. Stop with Ctrl+C, run the same `serve` command again in that shell and refresh. There should still be one inheritance. Stop the fixture with Ctrl+C.

### World history foundation

`GET /api/history` returns recorded historical events in chronological order. Optional query parameters are `type`, `entity` (a stable character or other entity ID), `kind` (such as `character`, used with `entity`), `limit` (1–100, default 50), and `offset` (default 0). `nextOffset` supplies the next page. Events with the same in-game minute retain their recording order. History is not sent with browser state or activity updates.

Existing activity and drama entries are **not** retroactively converted into history; automatic recording applies only to new qualifying transitions described below. Future systems should call `engine.history.record({ id, type, description, entities, metadata })` at the actual event. Supply a stable, unique occurrence ID (for example `storyline:42:resolved`); retrying identical data returns the original record, while reusing that ID for a different event fails. The simulation clock supplies the timestamp. Entities use `{ kind, id }`, not display names. Supported types are listed in `server/history/worldHistory.js` and can be extended there.

History is part of `data/state.json` and the existing `state.json.bak`, with the same graceful shutdown and recovery behavior as world state. Older saves without history load with an empty history. The current `dev` branch does not include a browser backup/export feature; copy the entire saved world when making a backup. As with other world state, changes since the last save can be lost after an abrupt crash. The JSON snapshot grows with history and is fully read on startup and rewritten on each save; queries scan the stored records, although their responses are limited. This is suitable for a modest number of significant events, not high-volume activity logging. Monitor save size and latency as the world grows; no history is automatically deleted.

To verify without modifying a real world, use an isolated fixture in two separate application processes:

```bash
node scripts/history-demo.js create /tmp/willowbrook-history-check.json
node scripts/history-demo.js inspect /tmp/willowbrook-history-check.json
```

The output should show the same `demo:community:1` ID and simulation time in both runs. Choose a new absolute path if the fixture already exists; the command refuses to overwrite one. To verify through an isolated headless server, run:

```bash
node scripts/history-demo.js serve /tmp/willowbrook-history-check.json
```

Open `http://127.0.0.1:3017/api/history` on that machine, note the event ID and time, stop the server with Ctrl+C, and run the same `serve` command again. Refresh the endpoint and check that both values match. This fixture server binds to localhost and never loads or overwrites the real world. For an actual running world, visit `/api/history?limit=10` on its normal private app address. This read-only endpoint has no separate authentication, just like the other existing app APIs.

### Automatic historical milestones

Accepted interactions can now record an established friendship (both weighted relationship levels reach 7 after at least three interactions), significant mutual deterioration (both fall to 3 or below), or recovery after significant strain (both reach 4.5). Friendship must fall below 6.5, or strain rise above 3.5, before that milestone can be recorded again. This hysteresis state is saved with the world. Existing relationships are used as the starting baseline; they are not retroactively recorded. Only the state actually applied by the simulation is considered, including accepted rule-based and AI-assisted actions; dialogue alone is not a historical event.

The start, climax, and conclusion of a rivalry or grudge storyline are recorded when those transitions occur. A conclusion means the existing storyline ended; it does not claim the characters reconciled. Ordinary chat and the temporary `/api/log` activity feed are not automatically saved as permanent history. The `/api/history` endpoint returns permanent milestones. Occupations are assigned at character creation, with no existing occupation-change mechanism to record. Older saves and the existing world snapshot backup continue to work; the browser backup/export feature is not present on this branch.

To see a controlled existing interaction produce history without changing a real world, run in a development checkout:

```bash
node scripts/history-integration-demo.js /tmp/willowbrook-integration-check.json
node scripts/history-demo.js serve /tmp/willowbrook-integration-check.json
```

The fixture path must not already exist. Open `http://127.0.0.1:3017/api/history` on that machine, note the friendship record's ID and time, stop the fixture server with Ctrl+C, and run the same `serve` command again. The record should be unchanged. The scenario uses a test world, applies the existing relationship interaction logic, and does not call an LLM.

### Browsing the History timeline

Open **History** in the top bar for the newest permanent events. Apply category, resident ID or name, and optional day filters; **Load older events** keeps those filters, and **Refresh** checks for newer records. Select an event for its details, then select an active resident to open their profile and center the map. Historical residents who are no longer active remain visible by ID. Activity in `/api/log` is temporary and separate from the permanent archive.

To test in Chromium without changing your real world, use a new absolute fixture path:

```bash
npm ci
node scripts/history-timeline-demo.js create /tmp/willowbrook-timeline-check.json
node scripts/history-timeline-demo.js serve /tmp/willowbrook-timeline-check.json
```

Open `http://127.0.0.1:3017`, select **History**, apply the Conflict category and resident `alice`, and use **Load older events**. Clear filters, select an entry, inspect its details, and select an active resident to locate them. Entries involving `former_resident` demonstrate an unavailable historical reference. Stop the fixture server with Ctrl+C and run the same `serve` command again; the records should remain. The fixture has 80 representative test events, binds only to localhost, and refuses to overwrite an existing file. A production world may have no events until significant developments occur.

For reverse chronological API pages use `order=desc&limit=25`, then send `before=<nextBefore>` from each response. A cursor preserves your place if new records arrive; refresh from the first page to see them. `fromDay` and `toDay` filter by inclusive simulation day on the server. The existing ascending `offset` API remains available. Filtering scans history on the server, so very large archives may increase query time; records are not copied into regular simulation updates.

### While you were away

On returning to the same world in the same browser, Willowbrook uses the last observed historical event ID and simulation time to prepare a short, deterministic report. It includes only saved historical records, never asks an LLM to write a summary, and reports elapsed **simulation** time rather than wall-clock downtime. Population changes are omitted because current history does not reliably track them. If no events were recorded during a simulated absence, the report says so. A first visit establishes a baseline without claiming an absence.

The marker is stored in that browser's local storage, so another browser or cleared site data starts a new baseline. A saved world has its own ID; switching worlds or restoring a save that no longer contains the marker resets the baseline rather than mixing histories. Old saves receive an ID on startup, which is preserved with the next world save. As with other changes, an abrupt crash before a save can lose unsaved progress. Reconnects use the same history cursor and do not repeat an already prepared report. Dismiss the report or open the full History panel to explore further.

For a controlled Chromium test without affecting your real world, choose an unused path and run:

```bash
npm ci
node scripts/welcome-back-demo.js create /tmp/willowbrook-welcome-check.json
node scripts/welcome-back-demo.js serve /tmp/willowbrook-welcome-check.json &
fixture_pid=$!
```

1. Open `http://127.0.0.1:3017` in Chromium. The first visit has no welcome-back report. Close the tab while the fixture server keeps running.
2. In the same terminal, run `kill -USR1 "$fixture_pid"`. This advances time and applies one existing friendship interaction **only in the test fixture**, then saves it.
3. Reopen the same address in the same Chromium profile. The report should show the event and elapsed simulated time. Select **Explore the town history** to investigate it, or dismiss it; refreshing should not repeat that event.
4. Stop the fixture with `kill -TERM "$fixture_pid"`. The fixture binds only to localhost and refuses to overwrite an existing file. The signal-based trigger is only for this test; normal gameplay records qualifying events automatically.

### Town statistics

Select **Stats** in the top bar to inspect current residents, existing buildings, and permanent historical-event counts. Values are current when the panel opens or when you select **Refresh**; the existing top bar continues to show live time and population. Category totals are derived from stored events, not AI estimates.

At each transition to a new simulation day, the server records the active population at the end of the day just completed. Observations are saved with the world and its previous-save `.bak`, with at most one per day. An older world has no observations before this feature starts; missing days are not filled in. The population chart displays individual measured points, not an interpolated line. Use **Older days** and **Newer days** to view bounded pages of up to 50 observations. The read-only `/api/town-statistics` endpoint exposes the same data; `limit` is 1–100 and `beforeDay` pages backwards.

To test without touching your real world, use an unused absolute path:

```bash
npm ci
node scripts/town-statistics-demo.js create /tmp/willowbrook-statistics-check.json
node scripts/town-statistics-demo.js serve /tmp/willowbrook-statistics-check.json
```

Open `http://127.0.0.1:3017` in Chromium and select **Stats**. Compare the population with the top-bar resident count and the totals from `/api/town-statistics`; check the category counts, the unchanged-population dots and the older/newer pages. Day 31 is intentionally missing in the fixture. Stop the fixture server with Ctrl+C and start it again with the same `serve` command to check the observations persist. The fixture binds only to localhost, uses no AI, and refuses to overwrite existing files. Its population changes are controlled test data, not new gameplay mechanics.

### Generational calendar

The calendar uses the same absolute simulation day as the existing clock: by default Days 1–12 are Year 1, Days 13–24 are Year 2, and so on. A simulation day still has 24 hours, and at 1× one in-game minute still takes five real seconds. The status bar shows the year alongside the existing absolute day and time. `/api/state` and `/api/stats` also expose `calendar` with `year`, `dayOfYear`, and `daysPerYear`.

For a **new** world, set `CALENDAR_DAYS_PER_YEAR` to a positive integer in the deployment `.env` before starting the container (or in the environment for a Node.js run). If unset, the default is `calendar.daysPerYear` in `config/default.json`, currently 12. The selected length is saved in `data/state.json` under `calendar` and included in the existing previous-save `.bak`. Later configuration changes do not alter that world's calendar. A legacy save with no calendar adopts the then-configured length when first opened; that choice is fixed once the world is saved. As with other unsaved changes, a crash before the next save can lose that migration. There is no separate browser backup/export feature on this branch; back up the world data volume.

Future systems can subscribe to `engine.calendar.on('day', listener)` and `engine.calendar.on('year', listener)` and register `engine.calendar.onAnniversary(dayOfYear, listener)`, which returns an unsubscribe function. Notifications are generated at real simulation day boundaries, never simply by loading a save. Anniversary registrations are runtime subscriptions: a future feature must restore its own subscriptions on startup and save any effects with the world. No birthdays or aging are implemented here.

To check a year boundary quickly without modifying a real world:

```bash
npm ci
node scripts/calendar-demo.js create /tmp/willowbrook-calendar-check.json
node scripts/calendar-demo.js serve /tmp/willowbrook-calendar-check.json
```

Open `http://127.0.0.1:3017` in Chromium. The isolated fixture begins paused at Year 1, Day 12, 23:59. Select 5× to see Year 2, Day 13 after about one real second; pause to inspect it. `/api/state` shows the same server calendar. Stop the fixture with Ctrl+C and run the same `serve` command again to verify the calendar survives restart. Choose a different absolute path if the fixture exists. It binds only to localhost and never overwrites a real save.

### Ages and birthdays

A resident's age is derived from their saved `birthDate` (calendar year and day of year) and the current simulation date. Founding residents in a new world start between ages 21 and 25, determined by their IDs. Years before the town's Year 1 can be zero or negative, allowing founding adults without changing the town calendar. Age is not stored as a separate changing number. The character profile shows age and birthday; `/api/characters` and `/api/character/<id>` also return them.

For an older world, residents without a birth date receive deterministic, varied adult ages and birthdays based on their existing IDs and the world's saved year length. Existing valid `age` and `birthday` fields are used when present and converted into the single birth date. Existing valid birth dates are retained. Invalid or conflicting prior age information stops startup rather than being silently overwritten. The migration becomes durable on the next successful world save; as with other unsaved changes, an abrupt crash before saving can lose it. It does not alter residents' relationships, personalities, jobs, or memories.

Age changes at the start of the resident's birthday in simulation time, with no wall-clock timer. Ordinary birthdays do not create historical records. Birthdays at ages 10, 20, 30 and so on create one `birthday_milestone` record, which can be explored in History; age remains accurate even without a record. Older application versions may not recognize this new event type, so retain a separate world backup before upgrading or rolling back. This does not introduce childhood behavior, aging restrictions, reproduction, or mortality. Future systems adding residents should supply a valid `birthDate` when creating them.

To check birthdays in an isolated world:

```bash
npm ci
node scripts/aging-demo.js create /tmp/willowbrook-aging-check.json
node scripts/aging-demo.js serve /tmp/willowbrook-aging-check.json
```

Open `http://127.0.0.1:3017` in Chromium. The fixture is paused at Year 1, Day 12, 23:59: Alice is 29 with a birthday on day 1 of the year, and Bob is 31 with a birthday on day 6. Select each through Townsfolk to inspect their profiles. Select 5×, wait for Year 2, Day 13, and pause: Alice should be 30 while Bob remains 31. `/api/characters` shows the same values, and History contains Alice's age-30 milestone. Stop with Ctrl+C and repeat the `serve` command to verify the ages and milestone persist. The fixture uses no LLM, binds only to localhost, and refuses to overwrite an existing file.

### Romantic partnerships

Adult residents can form an exclusive partnership after multiple accepted romantic interactions across at least three simulation days, with interest expressed by both, sufficient mutual affection, trust, attraction and interaction history, and a deterministic compatibility decision influenced by personality. Cautious residents need an additional day. These checks use existing relationship scores; the partnership does not introduce a competing score. Some pairs never form a partnership. Normal drama pacing still governs romantic and conflict actions, and no AI is required.

Partners can separate only after at least five simulation days together and severe relationship strain shown through conflict on three different days. A six-day cooldown follows separation. Formation and separation are recorded in permanent history; the saved shared partnership state records the active relationship and the history preserves ended ones. Existing saves without partnerships load with everyone single. Profiles show the current partner, if any, and link to that resident's profile. Eligibility rejects known close relatives—including parents, siblings, grandparents, aunts, uncles and first cousins—when stable `parentIds` and the necessary parent records are present. The current game has no genealogy system, so unknown family relationships cannot be inferred; future kinship features must supply and extend these checks. Back up the world before rollback: older application versions do not preserve partnership state when they save.

To inspect a controlled example without changing your world:

```bash
npm ci
node scripts/partnership-demo.js create /tmp/willowbrook-partnership-check.json
node scripts/partnership-demo.js serve /tmp/willowbrook-partnership-check.json &
fixture_pid=$!
```

Open `http://127.0.0.1:3017` in Chromium. The terminal identifies the compatible adult pair. Inspect their profiles; both start single. Run `kill -USR1 "$fixture_pid"` three times, waiting for the confirmation after each. In this disposable fixture only, each signal advances to the next simulated day and applies one accepted, paced flirt, alternating initiators. After the third, both profiles should identify each other; selecting the partner link opens their profile. History shows the formation event. Stop with `kill -TERM "$fixture_pid"` and run the same `serve` command again to confirm the partnership persists. The fixture binds only to localhost, uses no LLM, and refuses to overwrite an existing file. It is not a production control.

### Marriage, separation and divorce

Some established adult partners may marry after at least 12 simulation days together, strong mutual relationships, compatible personalities and interest expressed by both across at least three days. The decision is deterministic and not every couple will marry. Marriage uses the existing exclusive partnership and does not create separate relationship scores.

When existing partnership logic detects severe strain over three different days, married partners become **separated** instead of immediately ending their partnership. Separated spouses remain exclusive. They may reconcile through an accepted supportive interaction once both relationships are strong again. After at least six days separated, three further days of severe conflict can lead to divorce; divorce ends the partnership and applies the existing partnership cooldown. An eligible later partnership can lead to remarriage. No ceremonies, custody or property rules are included.

The shared marriage record preserves spouses, simulation dates, status and event references, including previous separations and divorces. The profile shows marital status, current spouse and up to five previous spouses; full records stay in the world save. Marriage, remarriage, separation and divorce appear in permanent History and welcome-back summaries. Older worlds begin with no marriages. Current kinship limitations remain: known parent IDs and available parent records are checked, but the game has no complete family tree. Back up world data before upgrading or rolling back; older versions cannot preserve marriage state and may not recognize the new `divorce` history type.

To inspect a controlled test without affecting a real world:

```bash
npm ci
node scripts/marriage-demo.js create /tmp/willowbrook-marriage-check.json
node scripts/marriage-demo.js serve /tmp/willowbrook-marriage-check.json &
fixture_pid=$!
```

The terminal names the established test partners. Open `http://127.0.0.1:3017` in Chromium and inspect both profiles. Run `kill -USR1 "$fixture_pid"` three times, waiting for the confirmation after each. In this disposable fixture only, each signal advances to an eligible simulated day and applies an accepted supportive interaction, alternating residents. Both profiles should show Married and link to the spouse; History shows the marriage. Stop with `kill -TERM "$fixture_pid"` and start the same `serve` command again to verify persistence. This fixture binds only to localhost, uses no LLM, and refuses to overwrite an existing file. It is not a production control.


### Households and residences

Existing residents are grouped by their current valid homes when an older world first loads; residents without a valid home remain unassigned. A home has a default capacity of four unless its building specifies a capacity. Existing residents and schedules are preserved, even if an older save already exceeds that capacity. Established adult partners may share a home after sustained mutual interactions; marriage is not required. After a partnership ends, the resident who moved in can move to a vacant home after a cooldown. If no suitable home is available, they remain together until one becomes available. Household and residence information is available in resident profiles. Household formation and moves appear in History and are included in the saved world and backups.

To try this without touching your real world, run these commands from the repository in a terminal (choose a different path if the file already exists):

```sh
node scripts/household-demo.js create /tmp/willowbrook-household-check.json
node scripts/household-demo.js serve /tmp/willowbrook-household-check.json &
fixture_pid=$!
```

The output identifies two established partners living in separate homes. Open `http://127.0.0.1:3017` in Chromium, select either resident, and inspect the Household section; select another resident to see a single-person household. Run `kill -USR1 "$fixture_pid"` three times, waiting for each confirmation. Each signal advances this disposable fixture to a suitable simulated day and applies an accepted social interaction. The partners' profiles should now identify the same residence and link to each other, and History should show their shared household. Stop the server with `kill -TERM "$fixture_pid"`, then run the same `serve` command again to confirm the profiles and history persist. Stop it with Ctrl+C when finished. The fixture binds to localhost, requires no AI, refuses to overwrite an existing file, and does not affect production data.

Older versions of Willowbrook cannot preserve household records. Back up the world before upgrading or rolling back.

### Housing demand and capacity

Open **Stats → Housing** and use **Refresh** for a current assessment. The original 12 homes have four places each. For new worlds, change `housing.capacityByType.home` in `config/default.json`. An explicit capacity on an individual building takes precedence. The world snapshot stores each home's capacity. Older homes without a saved value retain the previous four-place default. A capacity of zero makes a home unavailable.

The daily check uses active households and usable residential buildings. A spare place in an occupied home is available to that household. Another household needs a suitable vacant home of its own. Confirmed pregnancies reserve space with the gestational parent without adding to the population count. No space is reserved for hypothetical births.

The village tries to keep households together. Larger groups get first choice of the smallest vacant home that fits. Former partners can return to a previous home. A vacated home can then accommodate another group. The existing six-day moving cooldown applies. An adult living with a parent does not generate a housing request just by growing up. If an overcrowded family cannot move together, one adult child may take a smaller vacancy when that alone solves the crowding. They must have been an adult for at least one simulation year, be unpartnered, have no dependent in the household and have no pending birth. Ownership, jobs and schedules stay unchanged.

`engine.households.housingDemand()` and the `housing` field of `GET /api/town-statistics` return the same read-only assessment.

- `totalCapacity` counts places. `occupiedCapacity` counts filled places up to each home's limit. `excessResidents` and `unhousedResidents` account for the rest of the population.
- `vacantResidences`, `unhousedHouseholds` and `overcrowdedHouseholds` describe current assignments. `eligibleIndependentAdults` counts potential independent residents separately from actual demand.
- `plannedMoves` counts moves possible in existing housing, including moves waiting on cooldown. `surplusUnits` counts usable homes left over after these moves. An undersized vacancy can coexist with a need for a larger home.
- `needsHousing`, `additionalUnits` and `capacityTargets` give the estimated shortfall and minimum places per additional home. The estimate accounts for smaller homes that a larger replacement would free. `priority` is `reuse` when existing housing can help, `build` when a shortfall remains without a suitable move, or `none`. These signals never start construction.

History records household moves, the start of a shortage and its recovery. Reopening Stats or reloading a world cannot trigger a move or repeat a shortage warning.

For a disposable headless check, run `node scripts/housing-demo.js` in a development checkout after `npm ci`. The fixture gives Alice a one-person home and an existing pregnancy. All homes are occupied. When Dave moves in with Carol, his former home becomes available. Alice moves there and the waiting birth proceeds. Expect 13 residents, one vacant home, no additional homes needed and one shortage followed by one recovery after restart. The script removes its temporary files.

For a browser check, run `node scripts/housing-demo.js --keep`. Use the printed temporary directory in these commands.

```sh
demo=/path/printed/by/the/demo
node scripts/town-statistics-demo.js serve "$demo/shortage.json"
# After checking the shortage, press Ctrl+C before running the next command.
node scripts/town-statistics-demo.js serve "$demo/world.json"
```

Open `http://127.0.0.1:3017` in Chromium for each snapshot. Compare **Stats → Housing** and **History → Community**. Stop with Ctrl+C. Both files are isolated from the running village.

### Reproduction and newborn residents

Established adult partners who share a home may decide to have a child. Decisions run once per simulation day, use the existing relationship and family information, and need no LLM. Marriage is not required. The simulation assigns each resident a stable reproductive role derived from their ID (rather than guessing from a name or appearance); compatible roles, age, stable relationships, individual preferences, capacity, and limits are required. Pregnancies and their due days are saved. A due birth waits if the gestational parent or suitable housing is unavailable. Births add a permanent resident with two parent IDs, household membership and a History entry; the child also appears in population counts and welcome-back summaries.

Newborns remain at home and do not work, socialize autonomously, or consume AI decisions. As they age, they progress through childhood and adulthood as described below. The current close-family check uses available parent and grandparent data, not a complete family tree. Do not roll back to an older version without first backing up the world: older versions cannot preserve pregnancy or dependent behavior.

Defaults are in `config/default.json` under `reproduction`. Docker deployments can override any setting with an environment variable: prefix `REPRODUCTION_` and use uppercase snake case, such as `REPRODUCTION_MAX_POPULATION=40`, `REPRODUCTION_MAX_BIRTHS_PER_YEAR=3`, `REPRODUCTION_GESTATION_DAYS=9`, or `REPRODUCTION_DAILY_CHANCE=0.015`. Daily chance must be between 0 and 1; setting it to 0 stops new pregnancies. Existing pregnancies still progress. The birth-rate limit includes births in the previous calendar year and pending pregnancies, and the population and housing limits reserve room for pending births. Lowering a cap never deletes residents or cancels a pending birth. Inspect `/api/reproduction-status` for pending due days, effective settings and the latest daily reasons that couples or births were deferred. This endpoint contains resident IDs and should be treated like the rest of the private game interface.

To test without using or overwriting a real world, from the repository run:

```sh
node scripts/reproduction-demo.js create /tmp/willowbrook-birth-check.json
node scripts/reproduction-demo.js serve /tmp/willowbrook-birth-check.json &
fixture_pid=$!
```

Choose a different absolute path if the fixture already exists. In Chromium open `http://127.0.0.1:3017` and inspect Alice and Bob. Advance one isolated simulated day with `kill -USR1 "$fixture_pid"`; check `/api/reproduction-status` for a pending birth due on day 5. Stop with `kill -TERM "$fixture_pid"`, restart the same `serve` command in the background and set `fixture_pid=$!` again. Send three more `kill -USR1 "$fixture_pid"` commands, waiting for the terminal confirmation each time. On day 5 the population rises from 12 to 13. Search the directory for the new dependent, inspect their age, parents, and shared household, and open History filtered to Birth. `/api/town-statistics` shows the current population; advance one more day to record the completed day in the historical population chart. Stop and restart the fixture once more to confirm the child and birth record remain. Stop the final server with Ctrl+C or `kill -TERM "$fixture_pid"`. The fixture is paused, binds only to localhost, uses no LLM, and sets shorter timings only for this test.


### Childhood and adulthood

Residents born in Willowbrook progress by their existing simulation birthdays: infant/toddler at ages 0–2, child at 3–12, teenager at 13–17 and adult at 18 onward. Children play and socialize near home; teenagers can also visit the park. Their simple routines and friendly interactions are rule-based and do not make AI requests. Minors cannot work, form romantic partnerships, marry or reproduce. Childhood and adulthood milestones are recorded in History. Traits, interests and aspirations develop without changing a resident's ID, family, household or existing relationships.

A newly independent adult stays in the household and starts without an occupation; the game does not yet include a job market or automatically assign them work. Existing saved dependents are migrated to their age-appropriate stage without inventing past milestone events.

The default boundaries are in `config/default.json` under `lifecycle`. For a new world, Docker environment variables `LIFECYCLE_CHILD_AGE`, `LIFECYCLE_TEEN_AGE` and `LIFECYCLE_ADULT_AGE` can override them; the adult boundary must be at least 18 and all boundaries must be increasing. Boundaries are saved with the world, so later configuration changes do not silently change its residents' life stages. Back up the world before upgrading or rolling back; older versions do not understand these stages or their history events.

To test in a disposable world from the repository:

```sh
node scripts/development-demo.js create /tmp/willowbrook-development-check.json
node scripts/development-demo.js serve /tmp/willowbrook-development-check.json &
fixture_pid=$!
```

Choose a different absolute path if the fixture exists. Open `http://127.0.0.1:3017` in Chromium and search the resident directory for Robin. Their profile starts at age 0 as an infant, with Alice listed as a parent. Run `kill -USR1 "$fixture_pid"` once and wait for confirmation; Robin should be age 3 and a child. Repeat to reach age 13 (teenager), then again to reach age 18 (adult). The fixture advances the existing calendar to each birthday; it does not wait through the intervening real time. Inspect the interest, aspiration, personality and household, and filter History to Life milestones for childhood and adulthood. Stop the server with `kill -TERM "$fixture_pid"`, restart the same `serve` command and verify that Robin and the milestones remain. Stop the restarted process with Ctrl+C. The fixture uses no AI, binds to localhost, refuses to overwrite an existing save and does not touch the real world.

### Inherited personality

Newborns start with two or occasionally three traits selected from the existing personality vocabulary in `config/characters.json`. The selection tries to take one trait from each available biological parent, without combining the opposing pairs cheerful/grumpy, hardworking/lazy or adventurous/cautious. Some children receive an additional trait drawn from the same vocabulary. The child's unique ID supplies repeatable variation; no AI request is involved. Temporary moods and needs are never inherited. If one parent's character record is unavailable, the available parent and a valid varied trait are used; parent IDs are still preserved.

The birth event stores the initial traits, each available parent's traits at the time, and which parent or parents had each selected trait. Later development can change the current personality without changing that birth snapshot. Older children keep their existing personalities and birth records; no earlier inheritance is invented. The existing development limit of four traits still applies, so a child born with three traits has room for one later addition.

To compare several real birth records without touching a real save, from the repository run:

```sh
node scripts/personality-demo.js create /tmp/willowbrook-personality-check.json
node scripts/personality-demo.js inspect /tmp/willowbrook-personality-check.json
```

Choose a different absolute path if the fixture exists. The command creates five controlled births from Alice (cheerful, artistic) and Bob (kind, cautious), then prints each child's traits and whether they match Alice, Bob, or variation. The second command reloads the saved fixture and prints the same recorded results. This fixture directly triggers births for testing; normal family planning and population limits are unchanged. It does not start a server or use an LLM and refuses to overwrite an existing save.

### Natural mortality and remembrance

Natural mortality is checked once per simulated birthday. By default there is no natural mortality before age 65; at 65 the annual chance is 3%, rising by 1.2 percentage points per additional year and capped at 45%. Each resident and year have a repeatable independent outcome, so people have varied lifespans without a fixed death age. The model uses the simulation calendar, respects pause and speed, and does not require AI. It does not simulate disease, accidents or violence.

For Docker deployments, `MORTALITY_MIN_AGE`, `MORTALITY_BASE_ANNUAL_CHANCE`, `MORTALITY_ANNUAL_INCREASE`, and `MORTALITY_MAX_ANNUAL_CHANCE` override the defaults in `config/default.json`. Probabilities must be between 0 and 1, and the minimum age must be at least 18. Set the base, increase and maximum to 0 to disable new natural deaths. Changing these values changes future checks; it does not restore deceased residents.

A deceased resident is removed from the active population and kept in the world save with their identity, family, personality, age and date of death. Deaths appear in History and can be selected to open a remembered profile; they also become eligible for welcome-back summaries. Their spouse becomes widowed, and the remaining household stays intact. A dependent is associated with a surviving adult in the household when possible; otherwise the existing home remains under community care until a later guardianship system is available. A pending pregnancy ends if its gestational parent dies; if the other parent dies, it may continue and the child's biological link is preserved. Population charts record the change at the next completed-day observation. Older versions cannot preserve the archive or widowed marriage state; keep a separate backup before upgrading or rolling back.

To test without touching a real world, run from the repository:

```sh
node scripts/mortality-demo.js create /tmp/willowbrook-mortality-check.json
node scripts/mortality-demo.js serve /tmp/willowbrook-mortality-check.json &
fixture_pid=$!
```

Choose a different absolute path if the fixture exists. Open `http://127.0.0.1:3017` in Chromium and inspect elderly Alice, her spouse Bob, and their dependent Robin. Run `kill -USR1 "$fixture_pid"` once and wait for confirmation. The isolated test uses a 100% birthday probability: Alice dies at age 80, the active population falls, Bob's profile shows Widowed, and Robin remains in their household. Filter History to Death and select Alice to see her remembered profile, family, death date and events; there is no Follow button. Stop with `kill -TERM "$fixture_pid"`, restart the same `serve` command, and check that Bob and Alice's history remain. Stop the restarted server with Ctrl+C. This fixture is paused, localhost-only, uses no AI, refuses to overwrite an existing save and does not access real world data.

### Multigenerational family relationships

Family connections are derived from the existing `parentIds` and marriage records, including deceased residents. They are not stored as a second family tree. The resolver identifies parents, children, full and half-siblings, grandparents, grandchildren, aunts or uncles, nieces or nephews, first cousins, spouses and former spouses. If only one parent is known for a sibling pair, it reports `sibling` rather than guessing full or half. Names such as `aunt_uncle` are gender-neutral because the existing character data does not record gender.

Step-parents, stepchildren and step-siblings are derived from a biological parent's marriage and carry that marriage's status, including divorce or widowhood. A former step relationship is inferred only when the child had been born by the end of the marriage. A child born after a divorce is not assigned a former step-parent. Missing historical people remain identifiable by ID with an `unknown` status. Parentage validation rejects self-parenting, duplicate identities and ancestry cycles before loading or saving a world; it does not change or invent birth and marriage history.

Romantic partnerships, marriages, reproduction and romantic actions are blocked between direct biological ancestors or descendants at any generation, siblings, aunts or uncles and their nieces or nephews, and first cousins, including half-relatives. Existing explicit parent, child and sibling relationship tags are also respected when parentage is missing. Step-relatives are identified separately and are not automatically subject to these biological restrictions. Family membership does not create friendship scores: residents continue to develop or change relationships through existing interactions. No AI is required.

For an active or deceased resident, `GET /api/family/<id>` returns derived connections, their lineage, current or former marriage status where applicable, and whether biological romance is prohibited. `GET /api/family/<id>/compatibility/<other-id>` returns the biological restriction for a pair; other existing age, relationship and eligibility checks still apply. These endpoints are part of the same private game interface as the rest of the API.

To inspect a disposable three-generation fixture without touching a real save or starting a server:

```sh
node scripts/family-demo.js create /tmp/willowbrook-family-check.json
node scripts/family-demo.js inspect /tmp/willowbrook-family-check.json carol
node scripts/family-demo.js inspect /tmp/willowbrook-family-check.json grace
node scripts/family-demo.js inspect /tmp/willowbrook-family-check.json alice
```

Choose a different absolute path if the fixture exists. Carol's output should include Dave as a full sibling, Emma as a half-sibling, Henry as a former spouse, Leo as her current spouse, and Mia and Theo as current and former stepchildren. Grace's output includes deceased grandparent Alice, cousin Ivy, and step-sibling Mia. Biological relatives are marked as prohibited for romance. The `inspect` commands reload the saved fixture to verify persistence. The fixture uses no LLM and refuses to overwrite an existing file.

### Family archive

Open any active or remembered resident's profile and select **Family tree**. The focused resident appears between their parents, siblings, spouses and children. Choose **Show grandparents**, **Show grandchildren** or **Show other relatives** to explore additional branches, and **Show more** to load the next group of records. Select a person to refocus the tree, or select **Profile** to open their existing profile; living residents can be located on the map, while deceased residents are shown in their remembered profile. Current and former spouses are labeled separately, and marriage links are distinguished from biological relationships.

The archive displays up to five actual recorded events for the focused resident; **Open full history** opens the existing timeline filtered to them. The tree uses the family resolver and permanent history, not a separate database. It loads a small page per branch rather than a whole family, and does not reload on every simulation tick. Select **Refresh** for current ages and relationships; if a birth, death or relevant marriage change occurs while paging, the panel asks for a refresh before combining records.

To inspect the existing disposable three-generation fixture in Chromium:

```sh
node scripts/family-demo.js create /tmp/willowbrook-family-tree-check.json
node scripts/family-demo.js serve /tmp/willowbrook-family-tree-check.json
```

Choose a different absolute path if the fixture exists. Open `http://127.0.0.1:3017`, select Grace from Townsfolk, and open her family tree. Expand grandparents to find deceased Alice. Select Carol to inspect her children and her current spouse Leo and former spouse Henry; expand other relatives to find the stepchildren. Refocus Alice and open her profile or full history. Stop the fixture with Ctrl+C and run the same `serve` command again to confirm the records remain. The fixture runs on localhost, uses no LLM, refuses to overwrite an existing file and does not access your real world.
