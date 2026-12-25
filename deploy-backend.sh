#!/usr/bin/env bash
# Publish the local Tempo API and deploy it to the existing production service.
set -euo pipefail
cd "$(dirname "$0")"

region=us-west-2
account=489209122958
registry="$account.dkr.ecr.$region.amazonaws.com"
image="$registry/tempo-app:latest"
service="arn:aws:apprunner:$region:$account:service/tempo-app-service/b76027e20ee94132913e927874e04bc1"
api="https://aqgubuisev.us-west-2.awsapprunner.com"

fail() {
  echo "$*" >&2
  exit 1
}

case "$*" in
  --dry-run)
    echo "Would build the local src/api for linux/amd64 and push $image"
    echo "Would deploy $service, wait for completion and check $api/health"
    exit 0
    ;;
  -h|--help)
    echo "Usage: ./deploy-backend.sh [--dry-run]"
    echo "With no arguments, deploy the current local API files to production."
    exit 0
    ;;
  "") ;;
  *) fail "Usage: ./deploy-backend.sh [--dry-run]" ;;
esac

export AWS_PAGER=""
for tool in aws docker curl; do
  command -v "$tool" >/dev/null || fail "Missing required command: $tool"
done
docker info >/dev/null || fail "Start Docker Desktop and try again."
docker buildx version >/dev/null || fail "Install Docker Buildx and try again."

echo "Checking the production App Runner service in $region..."
details=$(aws apprunner describe-service --region "$region" --service-arn "$service" \
  --query 'Service.[Status,SourceConfiguration.ImageRepository.ImageIdentifier,SourceConfiguration.AutoDeploymentsEnabled]' \
  --output text)
read -r status source automatic <<< "$details"
[[ "$status" == RUNNING ]] || fail "App Runner is $status. No image was pushed."
[[ "$source" == "$image" && "$automatic" == False ]] || \
  fail "The App Runner image or deployment settings have changed. Check AWS before deploying."

echo "Building and publishing $image from the local working tree..."
aws ecr get-login-password --region "$region" | \
  docker login --username AWS --password-stdin "$registry"
docker buildx build --platform linux/amd64 --provenance=false --tag "$image" --push .

echo "Starting the production deployment..."
operation=$(aws apprunner start-deployment --region "$region" --service-arn "$service" \
  --query OperationId --output text)
[[ -n "$operation" && "$operation" != None ]] || fail "AWS returned no deployment ID. Check App Runner."
echo "Tracking App Runner operation $operation"

deadline=$((SECONDS + 1200))
while true; do
  status=$(aws apprunner list-operations --region "$region" --service-arn "$service" \
    --no-paginate --query "OperationSummaryList[?Id=='$operation'].Status | [0]" --output text)
  case "$status" in
    SUCCEEDED) break ;;
    PENDING|IN_PROGRESS|ROLLBACK_IN_PROGRESS|None|"") ;;
    *) fail "Deployment $operation ended with $status. Check the App Runner logs." ;;
  esac
  (( SECONDS < deadline )) || fail "Stopped waiting after 20 minutes. Check operation $operation in App Runner."
  sleep 10
done

echo "Deployment succeeded. Checking $api/health"
curl --fail --silent --show-error --retry 3 --max-time 15 "$api/health" || \
  fail "App Runner deployed the image, but the production health check failed."
echo
