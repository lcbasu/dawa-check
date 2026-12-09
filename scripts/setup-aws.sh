#!/usr/bin/env bash
# Create Dawa Check in YOUR AWS account with least-privilege roles.
# Nothing account-specific is stored in this repository: the account comes from your credentials at run time.
#
#   AWS_PROFILE=<your-profile> AWS_REGION=ap-south-1 ./scripts/setup-aws.sh
#
# It creates, per environment (preview, production), one IAM role that can only:
#   write this app's logs, reach this app's backend, call Amazon Nova 2 Lite, and call Amazon Polly.
# The app runs in Amplify Gen 3 "full" role-permissions mode on that role, because Polly has no typed integration.
set -euo pipefail

APP="${APP:-dawa-check}"
REGION="${AWS_REGION:?set AWS_REGION, e.g. ap-south-1 (Mumbai): CDSCO only answers connections from India}"
MODEL="${BEDROCK_MODEL_ID:-global.amazon.nova-2-lite-v1:0}"
AWS="${AWS_CLI:-aws}"
ACCOUNT="$($AWS sts get-caller-identity --query Account --output text)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

echo "Account ${ACCOUNT:0:4}…, region $REGION, app $APP"

for ENV in preview production; do
  ROLE="$APP-$ENV-$REGION-amplify"   # IAM is global; the region keeps deployments in different regions apart
  ENV_ARN="arn:aws:amplifygen3:$REGION:$ACCOUNT:app/$APP/environment/$ENV"
  cat > "$TMP/trust.json" <<JSON
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"amplifygen3.amazonaws.com"},"Action":"sts:AssumeRole",
 "Condition":{"StringEquals":{"aws:SourceAccount":"$ACCOUNT","aws:SourceArn":"$ENV_ARN"}}}]}
JSON
  cat > "$TMP/perms.json" <<JSON
{"Version":"2012-10-17","Statement":[
 {"Sid":"PushLogs","Effect":"Allow","Action":["logs:CreateLogStream","logs:PutLogEvents"],"Resource":[
   "arn:aws:logs:$REGION:$ACCOUNT:log-group:/aws/amplifygen3/$APP/build:log-stream:*",
   "arn:aws:logs:$REGION:$ACCOUNT:log-group:/aws/amplifygen3/$APP/$ENV/runtime-logs.local:log-stream:*"]},
 {"Sid":"CreateLogGroups","Effect":"Allow","Action":"logs:CreateLogGroup","Resource":[
   "arn:aws:logs:$REGION:$ACCOUNT:log-group:/aws/amplifygen3/$APP/build:*",
   "arn:aws:logs:$REGION:$ACCOUNT:log-group:/aws/amplifygen3/$APP/$ENV/runtime-logs.local:*"]},
 {"Sid":"CacheInvalidation","Effect":"Allow","Action":["amplifygen3:StartCacheRevalidation","amplifygen3:ResetCache"],
  "Resource":"$ENV_ARN/deployment/*"},
 {"Sid":"BackendConnect","Effect":"Allow","Action":"amplifygen3:Connect","Resource":"$ENV_ARN/branch/*",
  "Condition":{"StringEquals":{"aws:ResourceAccount":"$ACCOUNT"}}},
 {"Sid":"BackendDatabaseToken","Effect":"Allow","Action":"signin:CreateOAuth2Token",
  "Resource":"arn:aws:signin:$REGION:$ACCOUNT:service-principal/amplifygen3.amazonaws.com"},
 {"Sid":"ReadLabelWithNova","Effect":"Allow","Action":"bedrock:InvokeModel","Resource":[
   "arn:aws:bedrock:$REGION:$ACCOUNT:inference-profile/$MODEL",
   "arn:aws:bedrock:*::foundation-model/${MODEL#*.}"]},
 {"Sid":"SpeakWithPolly","Effect":"Allow","Action":"polly:SynthesizeSpeech","Resource":"*"}
]}
JSON
  if $AWS iam get-role --role-name "$ROLE" >/dev/null 2>&1; then
    $AWS iam update-assume-role-policy --role-name "$ROLE" --policy-document "file://$TMP/trust.json"
  else
    $AWS iam create-role --role-name "$ROLE" --assume-role-policy-document "file://$TMP/trust.json" \
      --description "Amplify Gen 3 $APP $ENV: logs, backend, Nova, Polly only" >/dev/null
  fi
  $AWS iam put-role-policy --role-name "$ROLE" --policy-name least-privilege --policy-document "file://$TMP/perms.json"
  echo "✓ role $ROLE"
done

if ! $AWS amplifygen3 app get --app "$APP" >/dev/null 2>&1; then
  $AWS amplifygen3 create --name "$APP" --role-permissions-mode full
fi
for ENV in preview production; do
  $AWS amplifygen3 env edit --env "$ENV" --role-permissions-mode full \
    --role-arn "arn:aws:iam::$ACCOUNT:role/$APP-$ENV-$REGION-amplify" >/dev/null
  $AWS amplifygen3 var set BEDROCK_MODEL_ID "$MODEL" -e "$ENV" >/dev/null
  # Secrets are random, generated here, and never printed or written to disk.
  openssl rand -hex 32 | tr -d '\n' | $AWS amplifygen3 var set RATE_LIMIT_SALT --secret -e "$ENV" >/dev/null
  # Web Push (VAPID) keys for medicine alerts. The public half is served to browsers; the private half is a secret.
  # Made once: new keys would silently cut off every phone already subscribed.
  if ! $AWS amplifygen3 var list -e "$ENV" 2>/dev/null | grep -q '^VAPID_PUBLIC_KEY='; then
    VAPID_JSON="$(npx --yes web-push@3 generate-vapid-keys --json)"
    $AWS amplifygen3 var set VAPID_PUBLIC_KEY "$(node -pe 'JSON.parse(process.argv[1]).publicKey' "$VAPID_JSON")" -e "$ENV" >/dev/null
    node -pe 'JSON.parse(process.argv[1]).privateKey' "$VAPID_JSON" | tr -d '\n' | $AWS amplifygen3 var set VAPID_PRIVATE_KEY --secret -e "$ENV" >/dev/null
    unset VAPID_JSON
  fi
  echo "✓ environment $ENV"
done

cat <<MSG

Done. Next:
  1. Pick a sync token and store it (keep a copy for the monthly GitHub Action):
       printf %s "\$SYNC_TOKEN" | $AWS amplifygen3 var set SYNC_TOKEN --secret -e preview
  2. $AWS amplifygen3 deploy                      # preview; prints the URL
  3. ./scripts/backfill.sh <url>                  # loads CDSCO alerts since 2019 and the banned-FDC list
MSG
