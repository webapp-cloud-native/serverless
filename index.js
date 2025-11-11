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

    const { email, token, firstName } = snsMessage;

    if (!email || !token) {
      console.error("Missing required fields: email or token");
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Missing required fields" }),
      };
    }

    // Check if email was already sent to prevent duplicates
    const alreadySent = await checkIfEmailSent(email, token);
    if (alreadySent) {
      console.log(`Email already sent to ${email} with token ${token}`);
      return {
        statusCode: 200,
        body: JSON.stringify({ message: "Email already sent" }),
      };
    }

    // Send verification email
    await sendVerificationEmail(email, token, firstName);

    // Track email in DynamoDB
    await trackEmailSent(email, token);

    console.log(`Verification email sent successfully to ${email}`);
    return {
      statusCode: 200,
      body: JSON.stringify({ message: "Verification email sent successfully" }),
    };
  } catch (error) {
    console.error("Error processing request:", error);
    throw error;
  }
};

/**
 * Check if email with this token was already sent
 */
async function checkIfEmailSent(email, token) {
  try {
    const params = {
      TableName: DYNAMODB_TABLE_NAME,
      KeyConditionExpression: "email = :email",
      FilterExpression: "contains(#tokenAttr, :token)",
      ExpressionAttributeNames: {
        "#tokenAttr": "token",
      },
      ExpressionAttributeValues: {
        ":email": email,
        ":token": token,
      },
    };

    const result = await docClient.send(new QueryCommand(params));
    return result.Items && result.Items.length > 0;
  } catch (error) {
    console.error("Error checking if email was sent:", error);
    return false; // If error, proceed with sending email
  }
}

/**
 * Send verification email via SES
 */
async function sendVerificationEmail(email, token, firstName) {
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
          Data: generateEmailHtml(firstName, verificationLink),
          Charset: "UTF-8",
        },
        Text: {
          Data: generateEmailText(firstName, verificationLink),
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
 * Generate HTML email content
 */
function generateEmailHtml(firstName, verificationLink) {
  const name = firstName || "there";

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body {
          font-family: Arial, sans-serif;
          line-height: 1.6;
          color: #333;
        }
        .container {
          max-width: 600px;
          margin: 0 auto;
          padding: 20px;
        }
        .header {
          background-color: #4CAF50;
          color: white;
          padding: 20px;
          text-align: center;
          border-radius: 5px 5px 0 0;
        }
        .content {
          background-color: #f9f9f9;
          padding: 30px;
          border-radius: 0 0 5px 5px;
        }
        .button {
          display: inline-block;
          padding: 12px 30px;
          background-color: #4CAF50;
          color: white;
          text-decoration: none;
          border-radius: 5px;
          margin: 20px 0;
        }
        .footer {
          text-align: center;
          margin-top: 20px;
          font-size: 12px;
          color: #666;
        }
        .warning {
          background-color: #fff3cd;
          border: 1px solid #ffc107;
          padding: 10px;
          border-radius: 5px;
          margin: 15px 0;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>Welcome to Our Application!</h1>
        </div>
        <div class="content">
          <h2>Hi ${name},</h2>
          <p>Thank you for registering! To complete your registration, please verify your email address by clicking the button below:</p>
          
          <div style="text-align: center;">
            <a href="${verificationLink}" class="button">Verify Email Address</a>
          </div>
          
          <div class="warning">
            <strong>⚠️ Important:</strong> This verification link will expire in <strong>1 minute</strong>. Please verify your email immediately.
          </div>
          
          <p>If the button doesn't work, copy and paste this link into your browser:</p>
          <p style="word-break: break-all; color: #4CAF50;">${verificationLink}</p>
          
          <p>If you didn't create an account, please ignore this email.</p>
        </div>
        <div class="footer">
          <p>This is an automated message, please do not reply.</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Generate plain text email content
 */
function generateEmailText(firstName, verificationLink) {
  const name = firstName || "there";

  return `
Welcome to Our Application!

Hi ${name},

Thank you for registering! To complete your registration, please verify your email address by clicking the link below:

${verificationLink}

IMPORTANT: This verification link will expire in 1 minute. Please verify your email immediately.

If you didn't create an account, please ignore this email.

---
This is an automated message, please do not reply.
  `.trim();
}
