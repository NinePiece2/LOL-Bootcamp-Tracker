# League of Legends Korean Bootcamp Tracker

## Table of Contents
- [League of Legends Korean Bootcamp Tracker](#league-of-legends-korean-bootcamp-tracker)
  - [Table of Contents](#table-of-contents)
  - [Want to deploy if for yourself?](#want-to-deploy-if-for-yourself)
  - [Features](#features)
  - [Tech Stack](#tech-stack)
  - [Prerequisites](#prerequisites)
  - [Setup](#setup)
    - [1. Clone and Install Dependencies](#1-clone-and-install-dependencies)
    - [2. Configure Environment Variables](#2-configure-environment-variables)
    - [3. Set Up Database](#3-set-up-database)
    - [4. Run the Application](#4-run-the-application)
  - [Usage](#usage)
    - [Adding Bootcampers](#adding-bootcampers)
    - [Dashboard Features](#dashboard-features)
  - [API Endpoints](#api-endpoints)
    - [Bootcampers](#bootcampers)
    - [Webhooks](#webhooks)
  - [How It Works](#how-it-works)
    - [Game Detection](#game-detection)
    - [Stream Detection](#stream-detection)
    - [Summoner Name Updates](#summoner-name-updates)
    - [Rate Limiting](#rate-limiting)
  - [Project Structure](#project-structure)
  - [Deployment](#deployment)
    - [Prerequisites for Production](#prerequisites-for-production)
    - [Deployment Options](#deployment-options)
      - [**Kubernetes:**](#kubernetes)
      - [**Docker Compose (recommended):**](#docker-compose-recommended)
  - [Future Enhancements](#future-enhancements)
  - [Contributing](#contributing)

A real-time dashboard for tracking League of Legends players during their Korean bootcamp sessions. Features live game detection via Riot API, Twitch stream integration, and multistream viewing.

## Want to deploy if for yourself?
Use the Docker Compose or Kubernetes configs given [here](#docker-compose-recommended)

## Features

- 📊 **Real-time Game Tracking** - Automatically detects when bootcampers start/end games using Riot Spectator API
- 🎮 **Live Stream Integration** - Twitch integration with EventSub webhooks for instant stream notifications  
- 📺 **MultiStream Viewing** - Watch multiple bootcampers stream simultaneously
- 🏆 **Rank Tracking** - Displays current rank, peak rank with LP, and leaderboard positions
- 🔄 **Auto Name Updates** - Automatically detects and updates summoner name changes using PUUID
- 🗃️ **PostgreSQL Database** - Persistent storage for bootcampers, games, and stream data
- ⚡ **Background Workers** - BullMQ-powered job queues for API polling and data processing
- 🎨 **Modern UI** - Built with Next.js, Tailwind CSS, and shadcn/ui

## Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Database:** PostgreSQL with Drizzle ORM
- **Authentication:** Better Auth with PostgreSQL-backed sessions
- **Job Queue:** BullMQ with PostgreSQL and a separate Go worker
- **UI:** Tailwind CSS, shadcn/ui, TanStack Table
- **APIs:** Riot Games API, Twitch Helix API
- **Rate Limiting:** Bottleneck.js

## Prerequisites

- Node.js 24 and npm
- Go 1.26 or newer
- PostgreSQL database
- Riot Games API key ([Get one here](https://developer.riotgames.com/))
- Twitch Developer Application ([Create one here](https://dev.twitch.tv/console))

## Setup

### 1. Clone and Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Create a `.env` file with the following values:

```env
# Database
DATABASE_URL="postgresql://username:password@localhost:5432/lol_bootcamp_tracker"

# Riot Games API
RIOT_API_KEY="RGAPI-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

# Twitch API
TWITCH_CLIENT_ID="your_twitch_client_id"
TWITCH_CLIENT_SECRET="your_twitch_client_secret"
TWITCH_EVENTSUB_SECRET="your_random_secret_string"
TWITCH_CALLBACK_URL="https://your-domain.com/api/webhooks/twitch"

# App Settings
NEXT_PUBLIC_APP_URL="http://localhost:3000"
BETTER_AUTH_URL="http://localhost:3000"
BETTER_AUTH_SECRET="<generate-a-unique-secret>"
```

### 3. Set Up Database

Do not apply the new baseline to an existing database. When ready to reset,
point `DATABASE_URL` at a **new, empty** PostgreSQL database and follow
[Database migration](docs/MIGRATION.md). Existing accounts and sessions are
not migrated; users must register again.

### 4. Run the Application

**Development mode:**

```bash
npm run dev
```

**Start background workers:**

In a separate terminal, run:

```bash
npm run workers
```

The app will be available at `http://localhost:3000`

### Tests

Run `npm run test:ui` for UI tests. `npm run test:auth` and `npm run test:ranks`
use `DATABASE_URL` to create and remove temporary schemas without modifying
existing tables or applying the Drizzle baseline. Run
`npm run test:db` only against a disposable PostgreSQL database: it applies the
Drizzle baseline in an isolated schema. Go tests run with `cd worker && go test
./...`; with `DATABASE_URL` set they use temporary schemas. `npm run
test:migrations` requires `DISPOSABLE_DATABASE_ADMIN_URL` with permission to
create a new temporary database; it applies the baseline only there.

## Usage

### Adding Bootcampers

1. Navigate to `/roster`
2. Click "Add Bootcamper"
3. Fill in:
   - Summoner name (required)
   - Region (required, e.g., "kr" for Korea)
   - Twitch username (optional, for stream tracking)
   - Role: Pro, Streamer, or Rookie (optional)
   - Start and end dates

The system will:
- Automatically fetch summoner data from Riot API
- Link Twitch account if provided
- Subscribe to Twitch EventSub for stream notifications
- Begin polling Spectator API every 60 seconds

### Dashboard Features

**Main Dashboard (`/`):**
- Live multistream embed when bootcampers are streaming
- Real-time game status tracking
- Stats overview (total bootcampers, live streams, active games)
- Filterable bootcamper list

**Roster Page (`/roster`):**
- Searchable, sortable, and filterable table
- Filter by status, role, or region
- View all bootcampers with their current status

## API Endpoints

### Bootcampers

- `GET /api/bootcampers` - List all bootcampers (supports query params: `status`, `role`, `region`)
- `POST /api/bootcampers` - Add a new bootcamper
- `GET /api/bootcampers/[id]` - Get bootcamper details
- `PATCH /api/bootcampers/[id]` - Update bootcamper
- `DELETE /api/bootcampers/[id]` - Delete bootcamper
- `GET /api/bootcampers/ranks` - Get rank data for all bootcampers (used by leaderboard)
- `POST /api/bootcampers/update-names` - Manually trigger summoner name updates for all bootcampers
- `POST /api/bootcampers/[id]/twitch-subscribe` - Subscribe to Twitch EventSub

### Webhooks

- `POST /api/webhooks/twitch` - Twitch EventSub webhook endpoint

## How It Works

### Game Detection

1. Background worker polls Riot Spectator API every 60 seconds for each active bootcamper
2. When a game starts:
   - Creates a `Game` record in the database
   - Updates bootcamper status to `in_game`
   - Emits real-time update to dashboard
3. When a game ends:
   - Updates bootcamper status to `idle`
   - Marks game as `completed`
   - Schedules a job to fetch match data after 60 seconds

### Stream Detection

1. **Background Worker (Twitch Stream Polling)**:
   - Polls Twitch API every 60 seconds for all bootcampers with Twitch accounts
   - Updates `TwitchStream` table with live status
2. **Webhook Handler**:
   - Receives Twitch EventSub `stream.online` and `stream.offline` notifications
   - Provides instant updates when a stream goes live/offline
3. **Dashboard Integration**:
   - Displays live streams in multistream grid layout
   - Shows up to 3 concurrent streams with responsive layout

### Summoner Name Updates

The system automatically handles summoner name changes:

1. **Background Worker**:
   - Runs every hour for all active bootcampers
   - Uses PUUID to fetch current account data from Riot Account API
   - Compares current name with stored name
   - Updates database if name has changed
2. **Manual Update**:
   - Call `POST /api/bootcampers/update-names` to trigger immediate check for all bootcampers
   - Returns list of detected name changes
3. **PUUID-based Tracking**:
   - All Riot API calls use PUUID (permanent unique ID)
   - Name changes don't break game/rank tracking
   - Riot ID (GameName#TAG) is updated automatically

### Rate Limiting

- The Go worker spaces Riot requests at least 1.2 seconds apart and honors
  `Retry-After` after rate limits. Run one worker replica per API key.
- The web process has a separate Bottleneck limiter; it does not share the
  worker's rate limit.

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── bootcampers/       # Bootcamper CRUD endpoints
│   │   └── webhooks/           # Twitch EventSub webhooks
│   ├── roster/                 # Roster management page
│   └── page.tsx                # Main dashboard
├── components/
│   ├── ui/                     # shadcn/ui components
│   └── add-bootcamper-dialog.tsx
├── lib/
│   ├── db.ts                   # Drizzle database connection
│   ├── riot-api.ts             # Riot API client with rate limiting
│   ├── twitch-api.ts           # Twitch API client
│   ├── types.ts                # TypeScript type definitions
│   └── drizzle/                # Database schema and stores
worker/                         # Go BullMQ worker
drizzle/                        # Database migrations
```

## Deployment

### Prerequisites for Production

1. **PostgreSQL database** (e.g., Supabase, Railway, or self-hosted)
2. **Publicly accessible URL** for Twitch webhooks
3. **SSL certificate** (Twitch EventSub requires HTTPS)

### Deployment Options

#### **Kubernetes:**
The sample expects an external PostgreSQL URL in the `url` key of the
`lol-bootcamp-database` secret, a Better Auth secret in `lol-bootcamp-auth`,
API credentials in `lol-bootcamp-api`, and a TLS secret named `ssl-cert`, all
in the `lol-bootcamp-tracker` namespace. See [migration instructions](docs/MIGRATION.md)
before deploying. The sample does not delete previously provisioned Redis
resources from an existing cluster. A TLS private key was previously committed
in the sample; rotate it if it was ever used.

After preparing the new database and secrets, set the web and worker image
tags in the sample manifests to the same built commit SHA, then apply them:

```bash
kubectl apply -f Kubernetes/
```

The manual deployment workflow updates images only; it does not apply the
manifests or migrate the database.

#### **Docker Compose (recommended):**
(Assuming you have docker and docker compose installed)
1. Clone the repo `git clone https://github.com/NinePiece2/LOL-Bootcamp-Tracker`
2. Go to the docker directory `cd LOL-Bootcamp-Tracker/docker`
3. Make SSL certificates for nginx `mkdir certs & openssl req -x509 -newkey rsa:2048 -keyout certs/ssl.key -out certs/ssl.crt -days 36500 -nodes -subj "/CN=localhost"`.
4. Generate secret for the app `../scripts/generate-secrets.sh`.
5. Edit the `.env` file with the secrets, Riot API Key, Twitch API key, deployed url and the admin user.
6. Prepare a new empty database and explicitly run both migration steps from
   [Database migration](docs/MIGRATION.md).
7. Run the containers `docker compose up -d`


## Future Enhancements

- [ ] Real-time updates via WebSocket/Server-Sent Events
- [ ] OP.GG data enrichment
- [ ] lolpros.gg integration
- [ ] Discord/Slack notifications
- [ ] Advanced analytics and stats
- [ ] Multi-region support
- [ ] Match history and VOD replay

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

