# Voice Call Application Documentation

## 1. System Architecture

This application implements a real-time Full Duplex Voice over IP (VoIP) solution connecting a browser-based client to the Public Switched Telephone Network (PSTN) using the Vonage Voice API.

### High-Level Overview

The system is composed of two primary subsystems:
1.  **React Frontend**: A browser-based client that captures microphone input and plays back received audio using the Web Audio API and AudioWorklets.
2.  **Ruby/Sinatra Backend**: A lightweight middleware that manages call control via Vonage APIs and bridges audio streams between the PSTN and the browser via WebSockets.

### Data Flow Diagram

```mermaid
graph LR
    Client[Browser Client] -- WebSocket (Audio + Events) --> Backend[Ruby Backend]
    Backend -- Vonage Voice API (HTTP) --> Vonage[Vonage Platform]
    Backend -- WebSocket (Binary PCM) --> Vonage
    Vonage -- PSTN --> Phone[Mobile/Landline]
```

### Component Details

#### Frontend (React + TypeScript)
-   **Audio Capture**: Utilizes `navigator.mediaDevices.getUserMedia` to capture raw audio.
-   **Audio Processing**:
    -   `recording-processor.js`: An AudioWorklet that captures 44.1kHz/48kHz input, downsamples it if necessary (though currently handled via raw capture), and buffers it for transmission.
    -   `player-processor.js`: An AudioWorklet that implements a jitter buffer and linear interpolation to upsample incoming 16kHz audio from Vonage to the browser's native sample rate for playback.
-   **Transport**: Uses `useCallAudioWebSocket` hook to manage the WebSocket connection, handling binary audio frames and JSON control messages separately.

#### Backend (Ruby + Sinatra + Puma)
-   **Call Control**: Exposes REST endpoints (`/vonage/call`, `/vonage/hangup`) to initiate and terminate calls.
-   **Event Handling**: Processes asynchronous webhooks from Vonage (`/vonage/event`) to track call status (Ringing, Answered, Completed) and synchronize state with the frontend.
-   **Audio Bridge**:
    -   Uses `faye-websocket` on top of the Puma web server to handle high-concurrency WebSocket connections.
    -   Implements a custom protocol where Binary frames represent 16-bit PCM audio (16kHz) and Text frames represent status updates.
    -   Maintains a session map to correlate internal WebSocket connections with Vonage Call UUIDs for proper lifecycle management.

---

## 2. Integration Guide: Vonage Voice to Ruby Applications

This section outlines the professional guidelines for integrating Vonage Voice API calling capabilities into an existing Ruby (Rails or Sinatra) application.

### Prerequisites
-   A Vonage Application with Voice capabilities enabled.
-   A private key associated with the Vonage Application.
-   A webhook endpoint reachable by Vonage (public URL or tunnel).

### Implementation Strategy

#### 1. Dependency Management
Ensure the following gems are included in the `Gemfile` to handle API requests and WebSocket streaming.

```ruby
gem "vonage"          # Official Vonage SDK
gem "faye-websocket"  # WebSocket handler
gem "puma"            # Threaded web server for concurrency
```

#### 2. Authentication Layer
Initialize the Vonage client using a secure method for key management. Avoid hardcoding credentials.

```ruby
def vonage_client
  Vonage::Client.new(
    application_id: ENV["VONAGE_APPLICATION_ID"],
    private_key: File.read(ENV["VONAGE_PRIVATE_KEY_PATH"])
  )
end
```

#### 3. Call Initiation (Outbound)
To initiate a call that connects to a WebSocket, use the NCCO (Nexmo Call Control Object) standard. The `answer_url` must point to an endpoint that returns the Connect NCCO.

```ruby
response = vonage_client.voice.create(
  to: [{ type: "phone", number: destination_number }],
  from: { type: "phone", number: purchased_number },
  answer_url: ["#{BASE_URL}/webhooks/answer"],
  event_url: ["#{BASE_URL}/webhooks/event"]
)
```

#### 4. The Answer Webhook (NCCO)
When the call is answered by the network, Vonage requests this endpoint. Return a `connect` action pointing to your WebSocket server.

```json
[
  {
    "action": "connect",
    "endpoint": [
      {
        "type": "websocket",
        "uri": "wss://your-domain.com/cable",
        "content-type": "audio/l16;rate=16000",
        "headers": {
          "call_id": "internal-reference-id"
        }
      }
    ]
  }
]
```

#### 5. WebSocket Audio Handling
The WebSocket endpoint must distinguish between audio and control messages. Vonage sends audio as binary frames.

-   **Incoming Audio (Vonage -> App)**: Received as Binary frames (16-bit Little Endian PCM at 16kHz).
-   **Outgoing Audio (App -> Vonage)**: Must be sent as Binary frames. Ensure your WebSocket library sends valid binary opcodes (e.g., by passing an Array of Integers or a byte-buffer).

**Critical Consideration for Audio Quality**:
-   Vonage expects **16kHz sample rate**.
-   Browsers typically operate at **44.1kHz or 48kHz**.
-   **Resampling is required**: You must downsample outgoing audio to 16kHz and upsample incoming audio to the browser's native rate. This is best performed in the browser using AudioWorklets to offload CPU usage from the backend.

#### 6. State Synchronization
Calls are asynchronous. Use the `event_url` webhook to listen for status changes:
-   `ringing`: The carrier has located the device.
-   `answered`: The callee has picked up.
-   `completed`: The call has ended.

Forward these events to your frontend client via the existing WebSocket connection to update the UI in real-time.

### Deployment Considerations
-   **Concurrency**: Use a threaded server like Puma. Event-based servers (like Thin) may have compatibility issues with certain WebSocket implementations on Windows environments.
-   **Latency**: Ensure your server is geographically close to the Vonage media servers to minimize audio delay.
-   **Security**: Always validate the JWT or signatures on incoming webhooks to prevent spoofing.

