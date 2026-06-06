// audio.js
// Desktop audio engine — matches the mobile send-on-release approach.
// Receives one complete base64-encoded audio file per transmission.

class AudioEngine {
  constructor() {
    this.audioContext    = null;
    this.micStream       = null;
    this.mediaRecorder   = null;
    this.isTransmitting  = false;
    this.isMuted         = false;
    this._recordedChunks = [];   // accumulate blobs during transmission
    this.playbackQueues  = new Map();
    this.onAudioChunk    = null;
    this.onTransmitStart = null;
    this.onTransmitStop  = null;
  }

  async init() {
    try {
      this.audioContext = new AudioContext({ sampleRate: 16000 });

      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate:       16000,
          channelCount:     1,
        },
        video: false,
      });

      console.log('[AUDIO] Microphone initialized successfully');
      return true;

    } catch (err) {
      console.error('[AUDIO] Microphone init failed:', err);
      return false;
    }
  }

  // PTT pressed — start recording, collect all blobs
  startTransmit(channelId) {
    if (this.isTransmitting || !this.micStream) return;
    this.isTransmitting  = true;
    this._recordedChunks = [];

    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume();
    }

    this.mediaRecorder = new MediaRecorder(this.micStream, {
      mimeType:           'audio/webm;codecs=opus',
      audioBitsPerSecond: 24000,
    });

    // Collect all chunks in memory during transmission
    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        this._recordedChunks.push(event.data);
      }
    };

    // When recorder stops, assemble the full blob and send it ONCE
    this.mediaRecorder.onstop = async () => {
      if (this._recordedChunks.length === 0) return;

      const fullBlob   = new Blob(this._recordedChunks, { type: 'audio/webm;codecs=opus' });
      const buffer     = await fullBlob.arrayBuffer();
      const uint8Array = new Uint8Array(buffer);

      // Convert to base64
      let binary = '';
      const chunkSize = 8192;
      for (let i = 0; i < uint8Array.length; i += chunkSize) {
        binary += String.fromCharCode(...uint8Array.subarray(i, i + chunkSize));
      }
      const base64 = btoa(binary);

      if (this.onAudioChunk) {
        this.onAudioChunk({ channel_id: channelId, audio_data: base64 });
      }
      console.log(`[AUDIO] Sent full transmission, size: ${base64.length} chars`);
    };

    // Use timeslice so ondataavailable fires during recording,
    // but onstop assembles the complete file
    this.mediaRecorder.start(100);

    if (this.onTransmitStart) this.onTransmitStart(channelId);
    console.log(`[AUDIO] Transmitting on channel ${channelId}`);
  }

  // PTT released — stop recorder, onstop fires and sends the full file
  stopTransmit() {
    if (!this.isTransmitting) return;
    this.isTransmitting = false;

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();  // triggers onstop above
    }

    if (this.onTransmitStop) this.onTransmitStop();
    console.log('[AUDIO] Transmission stopped');
  }

  // Receives one complete base64 audio file, decodes and plays it
  async playChunk(userId, base64AudioData) {
    if (this.isMuted || !this.audioContext || !base64AudioData) return;

    try {
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      // base64 → ArrayBuffer
      const binaryStr = atob(base64AudioData);
      const bytes     = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }

      console.log(`[AUDIO] Decoding incoming audio, size: ${bytes.length} bytes`);

      const audioBuffer = await this.audioContext.decodeAudioData(bytes.buffer.slice(0));

      if (!this.playbackQueues.has(userId)) {
        this.playbackQueues.set(userId, { nextTime: this.audioContext.currentTime });
      }

      const queue     = this.playbackQueues.get(userId);
      const startTime = Math.max(queue.nextTime, this.audioContext.currentTime + 0.02);
      const source    = this.audioContext.createBufferSource();
      source.buffer   = audioBuffer;
      source.connect(this.audioContext.destination);
      source.start(startTime);
      queue.nextTime  = startTime + audioBuffer.duration;

      console.log(`[AUDIO] Playing audio, duration: ${audioBuffer.duration.toFixed(2)}s`);

    } catch (err) {
      console.error('[AUDIO] Decode failed:', err.message);
    }
  }

  setMonitorMute(muted) {
    this.isMuted = muted;
    console.log(`[AUDIO] Monitor ${muted ? 'muted' : 'unmuted'}`);
  }

  clearUserQueue(userId) {
    this.playbackQueues.delete(userId);
  }

  async resume() {
    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
  }
}

window.audioEngine = new AudioEngine();