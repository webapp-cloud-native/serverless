const { SESClient, SendEmailCommand } = require("@aws-sdk/client-ses");
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
} = require("@aws-sdk/lib-dynamodb");

// Initialize AWS clients
const sesClient = new SESClient({
  region: process.env.AWS_REGION || "us-east-1",
});
const dynamoDbClient = new DynamoDBClient({
  region: process.env.AWS_REGION || "us-east-1",
});
const docClient = DynamoDBDocumentClient.from(dynamoDbClient);

// Environment variables
const DYNAMODB_TABLE_NAME = process.env.DYNAMODB_TABLE_NAME;
const SES_SENDER_EMAIL = process.env.SES_SENDER_EMAIL;
const DOMAIN_NAME = process.env.DOMAIN_NAME;

/**
 * Lambda handler function
 * Triggered by SNS when a new user registers
 */
exports.handler = async (event) => {
  console.log("Lambda function invoked");
  console.log("Event:", JSON.stringify(event, null, 2));

  try {
    // Parse SNS message
    const snsMessage = JSON.parse(event.Records[0].Sns.Message);
    console.log("SNS Message:", JSON.stringify(snsMessage, null, 2));

    // CRITICAL FIX: Changed from first_name to first_name to match SNS message
    const { email, token, first_name } = snsMessage;

    if (!email || !token) {
      console.error("Missing required fields: email or token");
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Missing required fields" }),
      };
    }

    console.log(`Processing verification for: ${email}`);

    // Check if email was already sent for this token (prevent duplicates)
    const existingEmails = await checkExistingEmail(email, token);

    if (existingEmails && existingEmails.length > 0) {
      console.log(`Duplicate email detected for ${email}, skipping send`);
      return {
        statusCode: 200,
        body: JSON.stringify({ message: "Email already sent for this token" }),
      };
    }

    // Send verification email
    console.log("Sending verification email...");
    await sendVerificationEmail(email, token, first_name || "User");

    // Track email in DynamoDB
    console.log("Tracking email in DynamoDB...");
    await trackEmailSent(email, token);

    console.log("Email verification process completed successfully");
    return {
      statusCode: 200,
      body: JSON.stringify({ message: "Verification email sent successfully" }),
    };
  } catch (error) {
    console.error("Error in Lambda handler:", error);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Failed to process verification email" }),
    };
  }
};

/**
 * Check if email was already sent for this token
 */
async function checkExistingEmail(email, token) {
  const params = {
    TableName: DYNAMODB_TABLE_NAME,
    FilterExpression: "email = :email AND #tok = :token",
    ExpressionAttributeNames: {
      "#tok": "token", // Map #tok to the reserved word "token"
    },
    ExpressionAttributeValues: {
      ":email": email,
      ":token": token,
    },
  };

  try {
    const result = await docClient.send(new QueryCommand(params));
    console.log(`Found ${result.Items.length} existing email records`);
    return result.Items;
  } catch (error) {
    console.error("Error checking existing emails:", error);
    // Don't throw - allow email to be sent if check fails
    return [];
  }
}

/**
 * Send verification email via SES
 */
async function sendVerificationEmail(email, token, first_name) {
  const verificationLink = `https://${DOMAIN_NAME}/v1/user/verify?email=${encodeURIComponent(
    email
  )}&token=${token}`;

  const params = {
    Source: SES_SENDER_EMAIL,
    Destination: {
      ToAddresses: [email],
    },
    Message: {
      Subject: {
        Data: "Verify Your Email Address",
        Charset: "UTF-8",
      },
      Body: {
        Html: {
          Data: generateEmailHtml(first_name, verificationLink),
          Charset: "UTF-8",
        },
        Text: {
          Data: generateEmailText(first_name, verificationLink),
          Charset: "UTF-8",
        },
      },
    },
  };

  try {
    const command = new SendEmailCommand(params);
    const response = await sesClient.send(command);
    console.log("SES Response:", response);
    return response;
  } catch (error) {
    console.error("Error sending email via SES:", error);
    throw error;
  }
}

/**
 * Track sent email in DynamoDB
 */
async function trackEmailSent(email, token) {
  const timestamp = Date.now();
  const ttl = Math.floor(timestamp / 1000) + 2 * 60; // 2 minutes TTL

  const params = {
    TableName: DYNAMODB_TABLE_NAME,
    Item: {
      email: email,
      timestamp: timestamp,
      token: token,
      sentAt: new Date().toISOString(),
      ttl: ttl,
    },
  };

  try {
    await docClient.send(new PutCommand(params));
    console.log("Email tracking record created in DynamoDB");
  } catch (error) {
    console.error("Error tracking email in DynamoDB:", error);
    throw error;
  }
}

/**
 * Generate plain text email
 */
function generateEmailText(first_name, verificationLink) {
  return `
Hello ${first_name},

Welcome! To complete your registration for Assigmnet 9 DEMO, please verify your email address by clicking the link below:

${verificationLink}

⚠️ IMPORTANT: This verification link will expire in 1 minute. Please verify your email immediately.

If you didn't create an account, please ignore this email.

This is an automated message, please do not reply.
  `.trim();
}

/**
 * Generate HTML email with styling
 */
function generateEmailHtml(first_name, verificationLink) {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Verify Your Email</title>
    </head>
    <body style="margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #f4f4f4;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; padding: 20px;">
        <div style="background-color: #4CAF50; color: white; padding: 20px; text-align: center;">
          <h1 style="margin: 0;">Email Verification</h1>
        </div>
        <div style="padding: 30px; line-height: 1.6; color: #333;">
          <p style="font-size: 16px;">Hello <strong>${first_name}</strong>,</p>
          <p>Welcome! To complete your registration, please verify your email address by clicking the button below:</p>
          
          <div style="text-align: center; margin: 30px 0;">
            <a href="${verificationLink}" 
               style="display: inline-block; padding: 15px 30px; background-color: #4CAF50; color: white; text-decoration: none; border-radius: 5px; font-weight: bold; font-size: 16px;">
              Verify Email Address
            </a>
          </div>
          
          <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0;">
            <strong>⚠️ Important:</strong> This verification link will expire in <strong>1 minute</strong>. Please verify your email immediately.
          </div>
          
          <p style="font-size: 14px;">If the button doesn't work, copy and paste this link into your browser:</p>
          <p style="word-break: break-all; color: #4CAF50; font-size: 12px;">${verificationLink}</p>
          
          <p style="font-size: 14px; color: #666;">If you didn't create an account, please ignore this email.</p>
        </div>
        <div style="background-color: #f4f4f4; padding: 15px; text-align: center; font-size: 12px; color: #666;">
          <p style="margin: 0;">This is an automated message, please do not reply.</p>
        </div>
      </div>
    </body>
    </html>
  `;
}
