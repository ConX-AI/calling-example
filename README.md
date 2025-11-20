# Quick Start Guide - Example call

This guide will help you set up and run the calling-example application on localhost, including creating a Vonage application, setting up tunnels, and configuring webhooks.

## Prerequisites

- Ruby (3.0+) installed
- Node.js (18+) and npm installed
- A Vonage account (sign up at https://dashboard.vonage.com/)
- ngrok or similar tunneling tool (for exposing localhost to Vonage webhooks)

## Step 1: Create a Vonage Application

1. *Log in to Vonage Dashboard*
    - Go to https://dashboard.vonage.com/
    - Sign in or create an account

2. *Create a New Application*
    - Navigate to *Applications* → *Create a new application*
    - Give it a name (e.g., "Voice Call ROR Local")
    - Enable *Voice* capability
    - Click *Generate public/private key pair* (this will download a private key file)
    - Save the private key file (e.g., private.key) in a secure location
    - Click *Create Application*

3. *Note Your Credentials*
   After creating the application, you'll need:
    - *Application ID* (visible in the application details)
    - *Private Key* (the file you downloaded)
    - *API Key* and *API Secret* (found in your account settings under "API credentials")

4. *Purchase a Phone Number* (Optional but recommended)
    - Go to *Numbers* → *Buy numbers*
    - Select a country and purchase a number
    - Link it to your application
    - Note the phone number (e.g., +1234567890)

## Step 2: Install Dependencies

### Backend (Ruby)

bash
cd calling-example/backend
bundle install


### Frontend (Node.js)

bash
cd calling-example/frontend
npm install


## Step 3: Set Up Environment Variables

### Backend Environment Variables

Create a .env file in the backend/ directory:

bash
cd calling-example/backend
touch .env


Add the following variables to .env:

env
# Vonage Application Credentials
VONAGE_APPLICATION_ID=your-application-id-here
VONAGE_PRIVATE_KEY_PATH=./private.key
# OR use VONAGE_PRIVATE_KEY if you want to paste the key directly (see note below)

# Vonage API Credentials (optional, but recommended)
VONAGE_API_KEY=your-api-key
VONAGE_API_SECRET=your-api-secret

# Your purchased Vonage phone number (must include country code, e.g., +1234567890)
VONAGE_NUMBER=+1234567890

# Base URL - will be set after ngrok setup
BASE_URL=https://your-ngrok-url.ngrok.io

# WebSocket URL for audio (optional, defaults to BASE_URL with ws://)
AUDIO_WS_URL=wss://your-ngrok-url.ngrok.io


*Note on Private Key:*
- Option 1: Use VONAGE_PRIVATE_KEY_PATH pointing to the downloaded .key file
- Option 2: Use VONAGE_PRIVATE_KEY and paste the entire key content (including -----BEGIN PRIVATE KEY----- and -----END PRIVATE KEY-----). If using this option, you may need to escape newlines as \n or use a single-line format.

### Frontend Environment Variables

Create a .env file in the frontend/ directory (optional, defaults are set):

bash
cd calling-example/frontend
touch .env


Add (optional, defaults work for localhost):

env
VITE_BACKEND_URL=http://localhost:9292
VITE_AUDIO_WS_URL=ws://localhost:9292/call-audio


## Step 4: Set Up ngrok Tunnel

1. *Install ngrok*
    - Download from https://ngrok.com/download
    - Or use: choco install ngrok (Windows) or brew install ngrok (Mac)

2. *Start ngrok*
   bash
   ngrok http 9292


3. *Copy the HTTPS URL*
    - You'll see something like: https://abc123.ngrok.io
    - Copy this URL - you'll need it for:
        - BASE_URL in your .env file
        - Vonage webhook configuration

4. *Update your .env file*
   env
   BASE_URL=https://abc123.ngrok.io
   AUDIO_WS_URL=wss://abc123.ngrok.io


*Important:* Keep ngrok running while testing. If you restart ngrok, you'll get a new URL and need to update both your .env and Vonage webhook settings.

## Step 5: Configure Vonage Webhooks

1. *Go to Your Application in Vonage Dashboard*
    - Navigate to *Applications* → Select your application

2. *Configure Webhook URLs*
    - *Answer URL*: https://your-ngrok-url.ngrok.io/vonage/answer
    - *Event URL*: https://your-ngrok-url.ngrok.io/vonage/event
    - *Fallback Answer URL*: https://your-ngrok-url.ngrok.io/vonage/answer (optional)

3. *Save the configuration*

## Step 6: Place Private Key File

If using VONAGE_PRIVATE_KEY_PATH, place your downloaded private key file in the backend/ directory:

bash
# Copy your downloaded private.key file to:
calling-example/backend/private.key


Make sure the path in .env matches the actual file location.

## Step 7: Test Your Credentials (Optional)

Before running the full app, you can test your Vonage credentials:

bash
cd calling-example/backend
ruby test_credentials.rb


This will verify:
- Environment variables are set correctly
- Private key file is valid
- JWT generation works
- API credentials are correct
- Voice capability is enabled

## Step 8: Run the Application

### Terminal 1: Start ngrok (if not already running)
bash
ngrok http 9292


### Terminal 2: Start Backend
bash
cd calling-example/backend
ruby server.rb


You should see:

Starting server on http://0.0.0.0:9292
[ENV] VONAGE_APPLICATION_ID=abc12345...
[ENV] VONAGE_API_KEY=1234...
[ENV] VONAGE_NUMBER=+1234567890
[ENV] BASE_URL=https://abc123.ngrok.io


### Terminal 3: Start Frontend
bash
cd calling-example/frontend
npm run dev


The frontend will be available at http://localhost:5173

## Step 9: Test the Application

1. *Open the frontend*
    - Navigate to http://localhost:5173 in your browser
    - Allow microphone permissions when prompted

2. *Make a Test Call*
    - Enter a phone number (include country code, e.g., +1234567890)
    - Click *Call*
    - The call status should update: calling → ringing → answered
    - Speak into your microphone - you should hear the other party and they should hear you

3. *End the Call*
    - Click *Hang up* when done

## Troubleshooting

### Backend won't start
- Check that all environment variables are set in backend/.env
- Verify Ruby dependencies: bundle install
- Check that port 9292 is not in use

### Frontend can't connect to backend
- Verify VITE_BACKEND_URL in frontend/.env matches your backend URL
- Check CORS settings in backend/app.rb (default allows http://localhost:5173)

### Vonage webhooks not working
- Ensure ngrok is running and URL is correct
- Verify webhook URLs in Vonage dashboard match your ngrok URL
- Check ngrok web interface (http://127.0.0.1:4040) to see incoming requests

### Audio not working
- Check browser console for errors
- Verify microphone permissions are granted
- Check that AudioWorklet files are accessible at /worklets/recording-processor.js and /worklets/player-processor.js
- Verify WebSocket connection is established (check browser Network tab)

### "Voice capability not enabled" error
- Go to Vonage dashboard → Your Application
- Ensure *Voice* capability is enabled
- Re-run test_credentials.rb to verify

### ngrok URL changed
- If you restart ngrok, you'll get a new URL
- Update BASE_URL and AUDIO_WS_URL in backend/.env
- Update webhook URLs in Vonage dashboard
- Restart the backend server
