// Based on Amazon's example worklet processor with resampling to 16kHz
class RecordingProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.sampleRate = 0;
    this.maxRecordingFrames = 0;
    this.numberOfChannels = 0;
    this.targetSampleRate = 16000; // Target 16kHz for PCM streaming

    if (options && options.processorOptions) {
      const {
        numberOfChannels,
        sampleRate,
        maxFrameCount,
      } = options.processorOptions;

      this.sampleRate = sampleRate;
      this.maxRecordingFrames = maxFrameCount;
      this.numberOfChannels = numberOfChannels;
    }

    this._recordingBuffer = new Array(this.numberOfChannels)
        .fill(new Float32Array(this.maxRecordingFrames));

    this.recordedFrames = 0;
    this.isRecording = false;

    this.framesSinceLastPublish = 0;
    this.publishInterval = this.targetSampleRate * 0.1; // 100ms chunks at 16kHz

    // Resampling buffer
    this.resampleBuffer = [];
    this.resampleRatio = this.sampleRate / this.targetSampleRate;

    this.port.onmessage = (event) => {
      if (event.data.message === 'UPDATE_RECORDING_STATE') {
        this.isRecording = event.data.setRecording;
      }
    };
  }

  // Simple linear interpolation resampler
  resample(inputBuffer, inputSampleRate, outputSampleRate) {
    if (inputSampleRate === outputSampleRate) return inputBuffer;
    
    const ratio = inputSampleRate / outputSampleRate;
    const outputLength = Math.floor(inputBuffer.length / ratio);
    const outputBuffer = new Float32Array(outputLength);
    
    for (let i = 0; i < outputLength; i++) {
      const inputIndex = i * ratio;
      const index = Math.floor(inputIndex);
      const fraction = inputIndex - index;
      
      if (index + 1 < inputBuffer.length) {
        outputBuffer[i] = inputBuffer[index] * (1 - fraction) + inputBuffer[index + 1] * fraction;
      } else {
        outputBuffer[i] = inputBuffer[index];
      }
    }
    
    return outputBuffer;
  }

  process(inputs, outputs) {
    for (let input = 0; input < 1; input++) {
      for (let channel = 0; channel < this.numberOfChannels; channel++) {
        for (let sample = 0; sample < inputs[input][channel].length; sample++) {
          const currentSample = inputs[input][channel][sample];

          // Copy data to recording buffer.
          if (this.isRecording) {
            this._recordingBuffer[channel][sample+this.recordedFrames] =
                currentSample;
          }

          // Pass data directly to output, unchanged.
          outputs[input][channel][sample] = currentSample;
        }
      }
    }

    const shouldPublish = this.framesSinceLastPublish >= this.publishInterval;

    // Validate that recording hasn't reached its limit.
    if (this.isRecording) {
      if (this.recordedFrames + 128 < this.maxRecordingFrames) {
        this.recordedFrames += 128;

        // Post a recording recording length update on the clock's schedule
        if (shouldPublish) {
          // Resample the buffer to 16kHz before sending
          const resampledBuffer = this._recordingBuffer.map(channelBuffer => 
            this.resample(channelBuffer.slice(0, this.recordedFrames), this.sampleRate, this.targetSampleRate)
          );
          
          this.port.postMessage({
            message: 'SHARE_RECORDING_BUFFER',
            buffer: resampledBuffer,
            recordingLength: resampledBuffer[0].length,
            originalSampleRate: this.sampleRate,
            targetSampleRate: this.targetSampleRate
          });
          this.framesSinceLastPublish = 0;
          this.recordedFrames = 0
        } else {
          this.framesSinceLastPublish += 128;
        }
      } else {
        this.recordedFrames += 128;
        
        // Resample the buffer to 16kHz before sending
        const resampledBuffer = this._recordingBuffer.map(channelBuffer => 
          this.resample(channelBuffer.slice(0, this.recordedFrames), this.sampleRate, this.targetSampleRate)
        );
        
        this.port.postMessage({
          message: 'SHARE_RECORDING_BUFFER',
          buffer: resampledBuffer,
          recordingLength: resampledBuffer[0].length,
          originalSampleRate: this.sampleRate,
          targetSampleRate: this.targetSampleRate
        });

        this.recordedFrames = 0;
        this.framesSinceLastPublish = 0;
      } 
    } else {
      this.recordedFrames = 0;
      this.framesSinceLastPublish = 0;
      return false;
    }

    return true;
  }
}

registerProcessor('recording-processor', RecordingProcessor);





