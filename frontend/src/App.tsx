import { useState, useCallback } from "react";
import { useCallAudioWebSocket } from "./hooks/useCallAudioWebSocket";

type CallStatus = "idle" | "calling" | "ringing" | "answered" | "ended";

export const App = () => {
  const [phoneNumber, setPhoneNumber] = useState("");
  const [callStatus, setCallStatus] = useState<CallStatus>("idle");
  const [callUuid, setCallUuid] = useState<string | null>(null);
  const [callId, setCallId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const backendUrl = import.meta.env.VITE_BACKEND_URL || "http://localhost:9292";

  const onStatusUpdate = useCallback((status: string) => {
    if (status === "ringing") {
      setCallStatus("ringing");
    } else if (status === "answered") {
      setCallStatus("answered");
    } else if (["completed", "failed", "busy", "unanswered", "rejected"].includes(status)) {
      setCallStatus("ended");
    }
  }, []);

  const { isStreaming, error: audioError, startForCall, stop } = useCallAudioWebSocket(onStatusUpdate);

  const startCall = async () => {
    setError(null);

    if (!phoneNumber) {
      setError("Please enter a phone number");
      return;
    }

    setCallStatus("calling");

    try {
      const res = await fetch(`${backendUrl}/vonage/call`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ to: phoneNumber })
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Failed to start call");
        setCallStatus("idle");
        return;
      }

      if (data.uuid) {
        setCallUuid(data.uuid);
      }

      if (data.callId) {
        setCallId(data.callId);
        await startForCall(data.callId);
      }
    } catch (e: any) {
      console.error("Failed to start call:", e);
      setError(e?.message || "Failed to start call");
      setCallStatus("idle");
    }
  };

  const hangupCall = async () => {
    if (!callUuid) return;

    try {
      await fetch(`${backendUrl}/vonage/hangup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ uuid: callUuid })
      });
    } catch (e) {
      console.error("Failed to hang up call:", e);
    } finally {
      setCallStatus("ended");
      await stop();
    }
  };

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#020617",
        color: "#e2e8f0",
        padding: "1.5rem"
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "28rem",
          padding: "1.5rem",
          borderRadius: "0.75rem",
          backgroundColor: "#020617",
          border: "1px solid #1e293b",
          boxShadow: "0 20px 25px -5px rgba(15,23,42,0.8), 0 10px 10px -5px rgba(15,23,42,0.7)"
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600, marginBottom: "0.5rem" }}>
          Browser Voice Call (No Transcription)
        </h1>
        <p style={{ fontSize: "0.875rem", color: "#94a3b8", marginBottom: "1.25rem" }}>
          Place a call from your browser to any phone number. Your microphone audio is streamed to
          the call via WebSocket, but no transcription is performed.
        </p>

        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem" }}>
          <input
            style={{
              flex: 1,
              borderRadius: "0.375rem",
              border: "1px solid #1e293b",
              backgroundColor: "#020617",
              padding: "0.5rem 0.75rem",
              fontSize: "0.875rem",
              color: "#e2e8f0"
            }}
            placeholder="+1 555 123 4567"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem" }}>
          <button
            onClick={startCall}
            disabled={callStatus === "calling" || callStatus === "answered"}
            style={{
              flex: 1,
              borderRadius: "0.375rem",
              border: "none",
              backgroundColor: "#22c55e",
              color: "#020617",
              fontSize: "0.875rem",
              fontWeight: 500,
              padding: "0.5rem 0.75rem",
              opacity: callStatus === "calling" || callStatus === "answered" ? 0.6 : 1,
              cursor: callStatus === "calling" || callStatus === "answered" ? "not-allowed" : "pointer"
            }}
          >
            Call
          </button>
          <button
            onClick={hangupCall}
            disabled={!callUuid || callStatus === "ended" || callStatus === "idle"}
            style={{
              borderRadius: "0.375rem",
              border: "none",
              backgroundColor: "#f97373",
              color: "#f9fafb",
              fontSize: "0.875rem",
              fontWeight: 500,
              padding: "0.5rem 0.75rem",
              opacity: !callUuid || callStatus === "ended" || callStatus === "idle" ? 0.6 : 1,
              cursor: !callUuid || callStatus === "ended" || callStatus === "idle" ? "not-allowed" : "pointer"
            }}
          >
            Hang up
          </button>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: "0.75rem",
            marginBottom: "0.75rem"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <span style={{ fontWeight: 600 }}>Status:</span>
            <span
              style={{
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                padding: "0.125rem 0.5rem",
                borderRadius: "9999px",
                backgroundColor: "#020617",
                border: "1px solid #1e293b"
              }}
            >
              {callStatus}
            </span>
            {isStreaming && (
              <span style={{ color: "#22c55e" }}>Mic streaming</span>
            )}
          </div>
          {callId && (
            <div style={{ color: "#64748b" }}>
              <span style={{ fontWeight: 600 }}>Call ID:</span> {callId}
            </div>
          )}
        </div>

        {(error || audioError) && (
          <div
            style={{
              borderRadius: "0.375rem",
              border: "1px solid #f97373",
              backgroundColor: "#450a0a",
              padding: "0.5rem 0.75rem",
              fontSize: "0.875rem",
              color: "#fee2e2",
              marginBottom: "0.5rem"
            }}
          >
            {error || audioError}
          </div>
        )}

        <div
          style={{
            fontSize: "0.75rem",
            color: "#64748b",
            marginTop: "0.5rem"
          }}
        >
          Backend URL: <code>{backendUrl}</code>
        </div>
      </div>
    </main>
  );
};



