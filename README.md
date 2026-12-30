# Email Verification Lambda Function

This Lambda function handles user email verification for the cloud-native web application.

## Overview

When a new user registers, the web application publishes a message to an SNS topic. This Lambda function is triggered by that SNS message and sends a verification email to the user via AWS SES.

## Prerequisites

- Node.js 20.x
- AWS CLI configured
- Access to AWS Lambda, SNS, SES, and DynamoDB

## Environment Variables

The Lambda function requires the following environment variables (configured via Terraform):

- `DYNAMODB_TABLE_NAME`: Name of the DynamoDB table for tracking sent emails
- `SES_SENDER_EMAIL`: Verified email address in SES for sending emails
- `DOMAIN_NAME`: Domain name for constructing verification links
- `AWS_REGION`: AWS region (default: us-east-1)

## Local Development

### Install Dependencies
```bash
npm install
```

### Test Locally

You can test the function locally by creating a test event:
```bash
# Create test event file
cat > test-event.json << 'EOF'
{
  "Records": [
    {
      "Sns": {
        "Message": "{\"email\":\"test@example.com\",\"token\":\"test-uuid-123\",\"first_name\":\"Test\"}"
      }
    }
  ]
}
EOF
```

## Deployment

Deployment is automated via GitHub Actions CI/CD pipeline. When a pull request is merged into `main`:

1. Dependencies are installed
2. Function code is packaged into a ZIP file
3. ZIP is uploaded to AWS Lambda in the DEMO account

## Message Format

The Lambda function expects SNS messages in the following JSON format:
```json
{
  "email": "user@example.com",
  "token": "uuid-v4-token",
  "first_name": "John"
}
```

## Features

- ✅ Sends HTML and plain text verification emails
- ✅ Skips repeat sends for the same email and token using DynamoDB tracking (best effort: if the lookup fails, the email is still sent)
- ✅ 1-minute token expiration warning
- ✅ Professional email template
- ✅ Comprehensive error handling and logging

## Email Template

The verification email includes:
- Welcome message with user's first name
- Call-to-action button for verification
- Warning about 1-minute expiration
- Plain text link as fallback
- Professional styling

## DynamoDB Tracking

Emails are tracked in DynamoDB with:
- Email address (partition key)
- Timestamp
- Token
- TTL (eligible for expiry after 2 minutes)

## Error Handling

The function handles:
- Missing required fields (email, token)
- SES sending errors
- DynamoDB access errors
- Duplicate message prevention

## Logs

All operations are logged to CloudWatch Logs for monitoring and debugging.
