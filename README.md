# Dawa Check

**Is your medicine on the government's failed list?**

Photograph the back of an Indian medicine strip. Dawa Check reads the batch number, maker and ingredients, then checks them against:

- every **Not of Standard Quality** and **spurious** drug alert India's regulator (CDSCO) has published since January 2019, about 7,300 failed batches, and
- every **fixed-dose combination banned** under Section 26A of the Drugs and Cosmetics Act that is still in force.

It reads the result aloud in **Hindi or English**, for people who can't read the small print.

Built on AWS Amplify Gen 3, Amazon Nova 2 Lite and Amazon Polly.

## Why

CDSCO publishes a list of failed batches every month: tablets that don't dissolve, wrong strength, fakes. The list sits on a government website as a table almost nobody reads. The medicine is often still on the shelf. Dawa Check puts that list behind a phone camera.

## How it works

| Step | What happens | Who decides |
|---|---|---|
| 1. Photo | Amazon Nova 2 Lite copies the batch, maker, product and ingredients off the label as JSON. | Nova transcribes. It never judges. |
| 2. Confirm | The user checks the reading and fixes any wrong character. Fields Nova was unsure of are highlighted. | The user |
| 3. Match | Exact batch match, a look-alike match (`0/O`, `1/I/L`, `8/B`, `5/S`…), and a manufacturer similarity check (Postgres `pg_trgm`). Ingredients are normalised and compared as a set with the banned list. | Deterministic code. No AI in the verdict. |
| 4. Hear it | A fixed sentence template is filled in and spoken by Amazon Polly (voice Kajal, Hindi and Indian English). | |

Verdicts: **failed** (batch and maker match), **check the maker** (batch matches a different company), **look-alike** (one easily-confused character away), **not on the list**.

## Architecture

### One check, end to end

```mermaid
sequenceDiagram
    autonumber
    actor U as You, on a phone
    participant W as Web app<br/>React + Vite
    participant A as API on Amplify Gen 3 compute<br/>Node + Hono
    participant N as Amazon Nova 2 Lite<br/>Bedrock Converse
    participant DB as Postgres<br/>Amplify Gen 3 backend
    participant P as Amazon Polly<br/>voice Kajal

    U->>W: Photograph the back of the strip
    W->>W: Shrink the photo on the phone
    W->>A: POST /api/read-label
    A->>A: Daily cap check, salted IP hash
    A->>N: Image in, ask for JSON
    N-->>A: Batch, maker, product, ingredients
    A-->>W: The reading. The photo is not stored.
    U->>W: Check the reading, fix any character
    W->>A: POST /api/check
    A->>DB: Exact batch, look-alike batch, maker similarity (pg_trgm), banned combinations
    DB-->>A: Matching alerts
    A-->>W: Verdict: failed, check the maker, look-alike or not on the list
    U->>W: Tap Listen
    W->>A: POST /api/speak with verdict and language
    A->>A: Fill a fixed sentence template, Hindi or English
    A->>P: SynthesizeSpeech, neural
    P-->>A: MP3
    A-->>W: Audio, cached
    W-->>U: The answer, read aloud
```

No AI decides the verdict. Nova only copies text off the label. The match is plain code and SQL.

### Infrastructure, from an empty AWS account

```mermaid
flowchart TB
    subgraph OPS["Setup, once, from your machine"]
        S1["1. scripts/setup-aws.sh<br/>IAM roles, app, secrets.<br/>Account read from your credentials."]
        S2["2. aws amplifygen3 deploy<br/>migrations + build"]
        S3["3. scripts/backfill.sh, from India<br/>fetches CDSCO alerts since 2019,<br/>pushes them to the app"]
        S1 --> S2 --> S3
    end

    PHONE(["People, on any phone"])

    subgraph AMP["AWS Amplify Gen 3 app: dawa-check, in your AWS account"]
        WAF["Managed firewall + HTTPS"]
        WEB["Static site<br/>React + Vite"]
        API["Server on /api<br/>Node + Hono<br/>IAM role: logs, own backend, Nova, Polly only<br/>Secrets: SYNC_TOKEN, RATE_LIMIT_SALT"]
        PG[("Postgres backend<br/>alerts · banned_fdc · sync_runs · usage_counters<br/>RLS on, no client grants")]
        WAF --> WEB
        WAF --> API
        API --> PG
    end

    BED["Amazon Bedrock<br/>Nova 2 Lite"]
    POL["Amazon Polly<br/>voice Kajal"]
    CDSCO["CDSCO public data<br/>NSQ and spurious alerts · banned FDCs"]
    MONTHLY["Each month, from India<br/>scripts/push-alerts.ts"]

    CDSCO -->|public JSON| S3
    S3 -->|POST /api/admin/import| AMP
    PHONE -->|HTTPS| WAF
    API -->|label photo| BED
    API -->|verdict sentence| POL
    CDSCO -->|public JSON| MONTHLY
    MONTHLY -->|POST /api/admin/import| WAF
```

- **Data stays server-side.** Every table has row level security on and no grants, so the browser-facing Data API serves nothing. Only the server reads the database.
- **No open AI or speech proxy.** `/api/speak` builds its sentence from a fixed template, so it can't be used as free text-to-speech. Label reading and speech have per-caller and global daily caps (IP hashed with a salted, daily-rotating key; raw IPs are never stored).
- **Photos are not stored.** The image goes to Nova and is discarded.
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
AWS_PROFILE=<your-profile> AWS_REGION=us-east-1 ./scripts/setup-aws.sh   # roles, app, variables
printf %s "$SYNC_TOKEN" | aws amplifygen3 var set SYNC_TOKEN --secret -e preview
aws amplifygen3 deploy                                                     # prints your URL
SYNC_TOKEN=... ./scripts/backfill.sh https://<your-url>
```

**Keeping the data fresh.** CDSCO's servers refuse connections from outside India, so a deployment in `us-east-1` can't pull the list itself, and neither can GitHub's hosted runners. Push each new month from a machine on an Indian network:

```bash
SYNC_TOKEN=... npx tsx scripts/push-alerts.ts https://<your-url> 2026-11 2026-12
```

The server still owns all parsing and matching; the script only carries CDSCO's public JSON across. If you host in a region inside India, or run the [weekly workflow](.github/workflows/monthly-sync.yml) on a self-hosted runner in India, `POST /api/admin/sync` lets the app pull directly.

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
