import { useCallback, useEffect, useRef, useState } from "react";

type MessageDataType = {
  message: "SHARE_RECORDING_BUFFER" | "UPDATE_RECORDING_STATE" | string;
  buffer: Float32Array[];
  recordingLength: number;
  originalSampleRate: number;
  targetSampleRate: number;
};

type RecordingProperties = {
  numberOfChannels: number;
  sampleRate: number;
  maxFrameCount: number;
};

const BASE_WS_URL = import.meta.env.VITE_AUDIO_WS_URL || "ws://localhost:9292/call-audio";

/**
 * Capture microphone audio and send 16-bit PCM chunks over WebSocket
 * for a given callId. This is the "browser leg" of the voice call.
 */
export const useCallAudioWebSocket = (
  onStatusUpdate?: (status: string) => void
) => {
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<AudioWorkletNode | null>(null);
  const playerNodeRef = useRef<AudioWorkletNode | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const pcmEncode = useCallback((input: Float32Array): ArrayBuffer => {
    const buffer = new ArrayBuffer(input.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buffer;
  }, []);

  const startForCall = useCallback(
    async (callId: string) => {
      if (!callId) return;
      if (isStreaming) return;

      try {
        setError(null);
        setIsStreaming(true);

        const audioContext = new window.AudioContext();
        audioContextRef.current = audioContext;

        try {
          await audioContext.audioWorklet.addModule("/worklets/recording-processor.js");
          await audioContext.audioWorklet.addModule("/worklets/player-processor.js");
        } catch (err) {
          // Error loading worklets
          throw new Error("Failed to load audio worklets");
        }

        // Setup Player Node
        const playerNode = new AudioWorkletNode(audioContext, "player-processor");
        playerNode.connect(audioContext.destination);
        playerNodeRef.current = playerNode;

        const wsUrl = `${BASE_WS_URL}?role=browser&callId=${encodeURIComponent(callId)}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          // Connection established
        };

        ws.onmessage = async (event) => {
          try {
            // Handle Binary Audio Data
            if (event.data instanceof Blob || event.data instanceof ArrayBuffer) {
              let arrayBuffer: ArrayBuffer;
              
              if (event.data instanceof Blob) {
                arrayBuffer = await event.data.arrayBuffer();
              } else {
                arrayBuffer = event.data;
              }
              
              // Convert Int16 PCM to Float32
              const int16Data = new Int16Array(arrayBuffer);
              const float32Data = new Float32Array(int16Data.length);
              for (let i = 0; i < int16Data.length; i++) {
                 // Normalize to -1.0 -> 1.0
                 float32Data[i] = int16Data[i] / 32768.0;
              }
              
              playerNode.port.postMessage({
                type: 'audio',
                samples: float32Data
              });
              return;
            }

            // Handle Text/JSON Control Messages
            if (typeof event.data === "string") {
                try {
                    const msg = JSON.parse(event.data);
                    // Handle status updates or other control messages
                    if (msg.type === "status" && onStatusUpdate) {
                        onStatusUpdate(msg.status);
                    }
                } catch (e) {
                    // Ignore non-JSON text messages
                }
            }
          } catch (err) {
             // Error processing message
          }
        };

        ws.onerror = (e) => {
          setError("Audio WebSocket error");
        };

        ws.onclose = () => {
          // Connection closed
        };

        // Set up audio capture
        const stream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: true
        });
        mediaStreamRef.current = stream;

        const source = audioContext.createMediaStreamSource(stream);

        const recordingprops: RecordingProperties = {
          numberOfChannels: 1,
          sampleRate: audioContext.sampleRate,
          maxFrameCount: (audioContext.sampleRate * 1) / 10
        };

        const mediaRecorder = new AudioWorkletNode(audioContext, "recording-processor", {
          processorOptions: recordingprops
        });
        mediaRecorderRef.current = mediaRecorder;

        const destination = audioContext.createMediaStreamDestination();

        mediaRecorder.port.postMessage({
          message: "UPDATE_RECORDING_STATE",
          setRecording: true
        } as any);

        source.connect(mediaRecorder).connect(destination);

        mediaRecorder.port.onmessageerror = (err) => {
          // Error handling
        };

        mediaRecorder.port.onmessage = (chunk: MessageEvent<MessageDataType>) => {
          if (chunk.data.message === "SHARE_RECORDING_BUFFER") {
            const audioBuffer = chunk.data.buffer[0];
            const abuffer = pcmEncode(audioBuffer);
            const audiodata = new Uint8Array(abuffer);

            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: "audio",
                  data: Array.from(audiodata)
                })
              );
            }
          }
        };
      } catch (err: any) {
        setError(err?.message || "Failed to start audio streaming");
        setIsStreaming(false);
      }
    },
    [isStreaming, pcmEncode, onStatusUpdate]
  );

  const stop = useCallback(async () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.close();
      wsRef.current = null;
    }
    
    if (playerNodeRef.current) {
      playerNodeRef.current.disconnect();
      playerNodeRef.current = null;
    }

    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.port.postMessage({
        message: "UPDATE_RECORDING_STATE",
        setRecording: false
      } as any);
      mediaRecorderRef.current.port.close();
      mediaRecorderRef.current.disconnect();
      mediaRecorderRef.current = null;
    }

    if (audioContextRef.current) {
      await audioContextRef.current.close();
      audioContextRef.current = null;
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    setIsStreaming(false);
  }, []);

  useEffect(() => {
    return () => {
      void stop();
    };
  }, [stop]);

  return {
    isStreaming,
    error,
    startForCall,
    stop
  };
};



