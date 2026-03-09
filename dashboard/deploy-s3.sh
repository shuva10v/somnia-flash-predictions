#!/bin/bash
set -e

BUCKET="somnia-flash-predictions-dashboard"
REGION="us-east-1"
CF_COMMENT="Somnia Flash Predictions Dashboard"
USE_CF=false

for arg in "$@"; do
  [ "$arg" = "--cloudfront" ] && USE_CF=true
done

echo "=== Flash Predictions Dashboard → S3 Deploy ==="

# 1. Build
echo "Building..."
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
nvm use 22 > /dev/null 2>&1
npm run build

# 2. Create bucket if it doesn't exist
if ! aws s3 ls "s3://$BUCKET" 2>/dev/null; then
  echo "Creating bucket: $BUCKET"
  aws s3 mb "s3://$BUCKET" --region "$REGION"
fi

# 3. Disable block public access
echo "Configuring public access..."
aws s3api put-public-access-block \
  --bucket "$BUCKET" \
  --public-access-block-configuration \
  "BlockPublicAcls=false,IgnorePublicAcls=false,BlockPublicPolicy=false,RestrictPublicBuckets=false"

# 4. Set bucket policy for public read
echo "Setting bucket policy..."
aws s3api put-bucket-policy --bucket "$BUCKET" --policy "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Sid\": \"PublicRead\",
    \"Effect\": \"Allow\",
    \"Principal\": \"*\",
    \"Action\": \"s3:GetObject\",
    \"Resource\": \"arn:aws:s3:::$BUCKET/*\"
  }]
}"

# 5. Enable static website hosting
echo "Enabling static website hosting..."
aws s3 website "s3://$BUCKET" \
  --index-document index.html \
  --error-document index.html

# 6. Sync dist/ to S3
echo "Uploading files..."
aws s3 sync dist/ "s3://$BUCKET" \
  --delete \
  --cache-control "public, max-age=31536000, immutable" \
  --exclude "index.html"

aws s3 cp dist/index.html "s3://$BUCKET/index.html" \
  --cache-control "no-cache, no-store, must-revalidate"

echo ""
echo "=== S3 Deployed ==="
echo "HTTP: http://$BUCKET.s3-website-$REGION.amazonaws.com"

if [ "$USE_CF" != true ]; then
  exit 0
fi

# 7. Create or find CloudFront distribution
echo ""
echo "Setting up CloudFront..."
ORIGIN="$BUCKET.s3-website-$REGION.amazonaws.com"

# Check if distribution already exists
DIST_ID=$(aws cloudfront list-distributions --query "DistributionList.Items[?Comment=='$CF_COMMENT'].Id" --output text 2>/dev/null)

if [ -z "$DIST_ID" ] || [ "$DIST_ID" = "None" ]; then
  echo "Creating CloudFront distribution..."
  DIST_ID=$(aws cloudfront create-distribution \
    --distribution-config "{
      \"CallerReference\": \"$(date +%s)\",
      \"Comment\": \"$CF_COMMENT\",
      \"Enabled\": true,
      \"DefaultRootObject\": \"index.html\",
      \"Origins\": {
        \"Quantity\": 1,
        \"Items\": [{
          \"Id\": \"S3-Website\",
          \"DomainName\": \"$ORIGIN\",
          \"CustomOriginConfig\": {
            \"HTTPPort\": 80,
            \"HTTPSPort\": 443,
            \"OriginProtocolPolicy\": \"http-only\"
          }
        }]
      },
      \"DefaultCacheBehavior\": {
        \"TargetOriginId\": \"S3-Website\",
        \"ViewerProtocolPolicy\": \"redirect-to-https\",
        \"AllowedMethods\": {\"Quantity\": 2, \"Items\": [\"GET\", \"HEAD\"]},
        \"CachedMethods\": {\"Quantity\": 2, \"Items\": [\"GET\", \"HEAD\"]},
        \"ForwardedValues\": {
          \"QueryString\": false,
          \"Cookies\": {\"Forward\": \"none\"}
        },
        \"Compress\": true,
        \"MinTTL\": 0,
        \"DefaultTTL\": 86400,
        \"MaxTTL\": 31536000
      },
      \"CustomErrorResponses\": {
        \"Quantity\": 1,
        \"Items\": [{
          \"ErrorCode\": 404,
          \"ResponseCode\": 200,
          \"ResponsePagePath\": \"/index.html\",
          \"ErrorCachingMinTTL\": 0
        }]
      },
      \"ViewerCertificate\": {
        \"CloudFrontDefaultCertificate\": true
      },
      \"PriceClass\": \"PriceClass_100\"
    }" --query "Distribution.Id" --output text)
  echo "Created distribution: $DIST_ID"
  echo "(CloudFront takes ~5 minutes to deploy globally)"
else
  echo "Found existing distribution: $DIST_ID"
  echo "Invalidating cache..."
  aws cloudfront create-invalidation \
    --distribution-id "$DIST_ID" \
    --paths "/*" > /dev/null
fi

# Get the CloudFront domain
CF_DOMAIN=$(aws cloudfront get-distribution --id "$DIST_ID" --query "Distribution.DomainName" --output text)

echo ""
echo "=== CloudFront Deployed ==="
echo "HTTPS: https://$CF_DOMAIN"
