# Dawa Check

**Check every medicine in the house, and keep watching them.**

Lay the strips from the medicine drawer side by side and take one photo. Dawa Check reads every pack and checks each one for four things:

| Check | Against | Example |
|---|---|---|
| **On the failed list** | every Not of Standard Quality and spurious (fake) drug alert India's regulator, CDSCO, has published since January 2019: about 7,300 batches | "Dolopar 500, batch PCTJ26008, failed a dissolution test" |
| **Past its date** | the expiry printed on the foil | "Coldnil expired in October 2026" |
| **The same medicine twice** | the other packs in the cabinet | "Paracetamol is in 2 of your medicines": a cold tablet plus a fever tablet is a common accidental double dose |
| **A banned mix** | every fixed-dose combination banned under Section 26A that is still in force | |

Then it **keeps watching**. The medicines stay on the phone; with alerts on, each new CDSCO list is matched against every saved batch and the phone gets a notification if one appears. The answer is read aloud in **Hindi or English** for people who can't read the small print.

Built on AWS Amplify Gen 3, Amazon Nova 2 Lite and Amazon Polly.

## Why

A batch reaches CDSCO's list months after it was sampled, when most strips are already at home. Checking once, at the shop, misses that. And a single batch lookup almost always says "not on the list", which helps nobody. A cabinet that is checked on four counts, and re-checked every month, is useful on most scans and catches the failure when it is finally published.

## How it works

| Step | What happens | Who decides |
|---|---|---|
| 1. Photo | Amazon Nova 2 Lite copies batch, maker, brand, ingredients and expiry off **every pack in the photo** as JSON. | Nova transcribes. It never judges. |
| 2. Review | One card per pack. The user fixes any misread character. | The user |
| 3. Check | Exact and look-alike batch match (`0/O`, `1/I`, `8/B`…) with a manufacturer similarity check (Postgres `pg_trgm`); expiry parsed from any printed format; ingredients normalised and compared across packs and with the banned list. | Deterministic code. No AI in any verdict. |
| 4. Hear it | A fixed sentence template summarises the cabinet, spoken by Amazon Polly (voice Kajal, Hindi and Indian English). | |
| 5. Watch | With alerts on, the phone's Web Push address and its batch numbers are stored. Each CDSCO sync matches new alerts against them and sends a notification. | Same matcher, same threshold |

## Architecture

### One photo, end to end

```mermaid
sequenceDiagram
    autonumber
    actor U as You, on a phone
    participant W as Web app<br/>React + Vite
    participant A as API on Amplify Gen 3 compute<br/>Node + Hono
    participant N as Amazon Nova 2 Lite<br/>Bedrock Converse
    participant DB as Postgres<br/>Amplify Gen 3 backend
    participant P as Amazon Polly<br/>voice Kajal

    U->>W: Photograph the strips, side by side
    W->>A: POST /api/read-label
    A->>N: Image in, ask for one JSON item per pack
    N-->>A: Batch, maker, brand, ingredients, expiry for each pack
    A-->>W: The readings. The photo is not stored.
    U->>W: Check each card, fix any character
    W->>W: Save to the cabinet on this phone
    W->>A: POST /api/cabinet/check with every saved medicine
    A->>DB: Batch matches, maker similarity, banned combinations
    A->>A: Expiry status, same ingredient across packs
    A-->>W: A finding per medicine, plus the summary
    U->>W: Tap Listen
    W->>A: POST /api/speak with the summary counts
    A->>P: Fixed template, Hindi or English
    P-->>W: The cabinet, read aloud
    U->>W: Turn on alerts
    W->>A: POST /api/watch with the push address and batch numbers
    A->>DB: Store watcher and watched batches
```

### Every month, when CDSCO publishes

```mermaid
sequenceDiagram
    autonumber
    participant G as GitHub Action, weekly
    participant A as API in ap-south-1
    participant C as CDSCO public data
    participant DB as Postgres
    participant PS as Browser push service<br/>FCM, Apple, Mozilla
    actor U as The phone that saved the batch

    G->>A: POST /api/admin/sync, Bearer token
    A->>C: Fetch the latest months
    C-->>A: New failed and fake batches
    A->>DB: Insert new alerts, returning their ids
    A->>DB: Match ids against watched batches, same company only
    A->>PS: Web Push, VAPID-signed, encrypted
    PS-->>U: Your saved medicine has failed a test
```

No AI decides anything. Nova only copies text off the labels. Every finding is plain code and SQL.

### Infrastructure, from an empty AWS account

```mermaid
flowchart TB
    subgraph OPS["Setup, once, from your machine"]
        S1["1. scripts/setup-aws.sh<br/>IAM roles, app, secrets.<br/>Account read from your credentials."]
        S2["2. aws amplifygen3 deploy<br/>migrations + build"]
        S3["3. scripts/backfill.sh<br/>app pulls CDSCO alerts since 2019"]
        S1 --> S2 --> S3
    end

    PHONE(["People, on any phone"])

    subgraph AMP["AWS Amplify Gen 3 app: dawa-check, ap-south-1 Mumbai"]
        WAF["Managed firewall + HTTPS"]
        WEB["Static site<br/>React + Vite"]
        API["Server on /api<br/>Node + Hono<br/>IAM role: logs, own backend, Nova, Polly only<br/>Secrets: SYNC_TOKEN, RATE_LIMIT_SALT, VAPID_PRIVATE_KEY"]
        PG[("Postgres backend<br/>alerts · banned_fdc · watchers · watched_batches<br/>sync_runs · usage_counters<br/>RLS on, no client grants")]
        WAF --> WEB
        WAF --> API
        API --> PG
    end

    BED["Amazon Bedrock<br/>Nova 2 Lite"]
    POL["Amazon Polly<br/>voice Kajal"]
    CDSCO["CDSCO public data<br/>NSQ and spurious alerts · banned FDCs"]
    PUSH["Browser push services<br/>FCM · Apple · Mozilla"]
    ACT["GitHub Action, weekly<br/>POST /api/admin/sync"]

    S3 -->|POST /api/admin/sync| AMP
    PHONE -->|HTTPS| WAF
    API -->|label photo| BED
    API -->|verdict sentence| POL
    API -->|pulls new alerts| CDSCO
    API -->|alerts, Web Push| PUSH
    PUSH -.->|notification| PHONE
    ACT --> WAF
```

- **Data stays server-side.** Every table has row level security on and no grants, so the browser-facing Data API serves nothing. Only the server reads the database.
- **No open AI or speech proxy.** `/api/speak` builds its sentence from a fixed template, so it can't be used as free text-to-speech. Label reading and speech have per-caller and global daily caps (IP hashed with a salted, daily-rotating key; raw IPs are never stored).
- **Photos are not stored.** The image goes to Nova and is discarded.
- **The cabinet lives on the phone.** Medicines are kept in the browser's storage. Turning on alerts sends only batch numbers, company keys and the phone's Web Push address: no name, no phone number, no account. Push is sent only to the known browser push services, so a stored address can't be aimed at another host.
- **Least privilege.** The app's IAM role can write its own logs, reach its own backend, invoke one model and call Polly. Nothing else.

## Run it locally

Needs Node 22, Docker, and AWS CLI 2.43+ (`aws amplifygen3`). AWS credentials with Bedrock (Nova 2 Lite) and Polly access are needed only for label reading and speech.

```bash
npm ci
cp .env.example .env.local        # fill in your profile and two random strings
aws amplifygen3 local run         # starts Postgres, applies migrations, runs web + API
```

Then load the data into the local database:

```bash
SYNC_TOKEN=<from .env.local> ./scripts/backfill.sh http://localhost:3000
```

Tests: `npm test`.

## Deploy it to your own AWS account

Nothing in this repository names an AWS account. The setup script reads yours from your credentials.

```bash
AWS_PROFILE=<your-profile> AWS_REGION=ap-south-1 ./scripts/setup-aws.sh   # roles, app, variables
printf %s "$SYNC_TOKEN" | aws amplifygen3 var set SYNC_TOKEN --secret -e preview
aws amplifygen3 deploy                                                     # prints your URL
SYNC_TOKEN=... ./scripts/backfill.sh https://<your-url>
```

**Host it in India.** CDSCO's servers refuse connections from outside India: a deployment in `us-east-1` times out before it connects. In `ap-south-1` (Mumbai) the app pulls the list itself. Nova 2 Lite runs there through the `global.` inference profile; Polly's Kajal voice is in-region.

**Keeping the data fresh.** For weekly refreshes, add repository secrets `DAWA_CHECK_URL` and `SYNC_TOKEN`, and the variable `SYNC_ENABLED=true`. The [workflow](.github/workflows/monthly-sync.yml) only knocks; the app does the fetching from Mumbai. Hosting outside India? Fetch from an Indian network and push instead:

```bash
SYNC_TOKEN=... npx tsx scripts/push-alerts.ts https://<your-url> 2026-11 2026-12
```

**Cost.** Hosting and the database run on the Amplify Gen 3 free plan. Each label read is one Nova 2 Lite call with a ~1600px image; each spoken result is one Polly neural request (~150 characters, cached). The daily caps in `server/limits.ts` bound the worst case; change them with `LIMIT_*` variables.

## Data sources

- CDSCO, *Notifications › NSQ Alerts*: monthly Not of Standard Quality and spurious drug lists, read from the public JSON behind [cdscoonline.gov.in](https://cdscoonline.gov.in).
- CDSCO, *Drugs › FDC*: notifications prohibiting fixed-dose combinations (2016–2026), parsed into [`data/banned-fdc.json`](data/banned-fdc.json). Bans the consolidated list marks as stayed, revoked, quashed or under examination are left out. Bans on one dosage form only are shown as such.

## Limits, stated plainly

- A batch **not** on the list is not proof of quality. Most batches are never tested.
- Batch numbers aren't unique across companies, which is why the maker check exists.
- The data is as current as CDSCO's last monthly list; the app shows the latest month it holds.
- Dawa Check reports public government alerts. It is not medical advice and is not affiliated with CDSCO or the Government of India.

## License

Apache-2.0
