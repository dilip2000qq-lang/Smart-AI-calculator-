import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useImperativeHandle,
  forwardRef,
} from 'react';
import {
  Mic,
  Volume2,
  VolumeX,
  Loader2,
  Sparkles,
  Square,
  Globe,
  ShieldAlert,
  HelpCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import { ShortcutLegend, ShortcutTooltip } from './ShortcutHint';

export interface VoiceConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language?: 'en' | 'hi';
}

export interface VoiceCommandBarHandle {
  toggleListening: () => void;
  stopListening: () => void;
  isListening: () => boolean;
}

interface VoiceCommandBarProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenHelp?: () => void;
  onProcessTranscript: (transcript: string) => Promise<void>;
  onProcessAudioBlob: (audioBase64: string, mimeType: string) => Promise<void>;
  voiceReplyEnabled: boolean;
  setVoiceReplyEnabled: (v: boolean) => void;
  voiceLang: 'hi' | 'en';
  setVoiceLang: (lang: 'hi' | 'en') => void;
  lastTranscript: string;
  lastSummary: string;
  isProcessing: boolean;
  isSpeaking: boolean;
  onStopSpeaking: () => void;
  onSpeakText: (text: string, language?: 'en' | 'hi') => void;
  conversation: VoiceConversationTurn[];
  voiceError: string | null;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [subIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type VoiceErrorCode =
  | 'permission-denied'
  | 'no-microphone'
  | 'mic-busy'
  | 'network-offline'
  | 'network-error'
  | 'no-speech'
  | 'unsupported-browser'
  | 'insecure-context'
  | 'capture-failed';

interface BilingualVoiceError {
  code: VoiceErrorCode;
  en: string;
  hi: string;
  retryable: boolean;
}

const VOICE_ERROR_MESSAGES: Record<VoiceErrorCode, Omit<BilingualVoiceError, 'code'>> = {
  'permission-denied': {
    en: 'Microphone permission denied. Allow microphone access in your browser site settings, then tap Retry.',
    hi: 'माइक्रोफ़ोन की अनुमति नहीं मिली। कृपया ब्राउज़र की साइट सेटिंग्स में माइक्रोफ़ोन एक्सेस चालू करें और फिर से प्रयास करें।',
    retryable: true,
  },
  'no-microphone': {
    en: 'No microphone device found. Connect a microphone or type your command below.',
    hi: 'कोई माइक्रोफ़ोन डिवाइस नहीं मिला। कृपया माइक्रोफ़ोन जोड़ें या नीचे अपना सवाल टाइप करें।',
    retryable: true,
  },
  'mic-busy': {
    en: 'Microphone is busy or could not be accessed. Close other apps using the mic and tap Retry.',
    hi: 'माइक्रोफ़ोन व्यस्त है या चालू नहीं हो सका। माइक्रोफ़ोन उपयोग करने वाले अन्य ऐप बंद करें और पुनः प्रयास करें।',
    retryable: true,
  },
  'network-offline': {
    en: 'You appear to be offline. Connect to the internet for voice recognition, or type simple math expressions below.',
    hi: 'इंटरनेट कनेक्शन उपलब्ध नहीं है। वॉइस पहचान के लिए इंटरनेट से जुड़ें, या नीचे गणित का प्रश्न टाइप करें।',
    retryable: true,
  },
  'network-error': {
    en: 'Network error during voice recognition. Check your internet connection and tap Retry.',
    hi: 'वॉइस पहचान के दौरान नेटवर्क त्रुटि हुई। अपना इंटरनेट कनेक्शन जांचें और फिर से प्रयास करें।',
    retryable: true,
  },
  'no-speech': {
    en: 'No speech detected. Speak clearly closer to the microphone and tap Retry.',
    hi: 'कोई आवाज़ सुनाई नहीं दी। माइक्रोफ़ोन के पास स्पष्ट बोलें और फिर से प्रयास करें।',
    retryable: true,
  },
  'unsupported-browser': {
    en: 'Voice input is not supported in this browser. Try Chrome, Edge, or Safari, or type your command below.',
    hi: 'यह ब्राउज़र वॉइस इनपुट का समर्थन नहीं करता है। कृपया Chrome, Edge या Safari का उपयोग करें, या नीचे टाइप करें।',
    retryable: false,
  },
  'insecure-context': {
    en: 'Microphone access requires a secure HTTPS connection. Please open this app over HTTPS or type below.',
    hi: 'माइक्रोफ़ोन के लिए सुरक्षित HTTPS कनेक्शन आवश्यक है। कृपया HTTPS पर खोलें या नीचे अपना कमांड टाइप करें।',
    retryable: false,
  },
  'capture-failed': {
    en: 'Unable to capture audio cleanly. Please tap Retry or type your command below.',
    hi: 'ऑडियो रिकॉर्ड करने में समस्या आई। कृपया फिर से प्रयास करें या नीचे अपना कमांड टाइप करें।',
    retryable: true,
  },
};

function buildBilingualError(code: VoiceErrorCode): BilingualVoiceError {
  return { code, ...VOICE_ERROR_MESSAGES[code] };
}

async function encodeAudioBlobToWavDataUrl(
  blob: Blob
): Promise<{ dataUrl: string; mimeType: string } | null> {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const numChannels = audioBuffer.numberOfChannels;
    const srcLength = audioBuffer.length;
    if (!numChannels || srcLength === 0) return null;

    // Mix down to mono
    const mono = new Float32Array(srcLength);
    for (let ch = 0; ch < numChannels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < srcLength; i++) {
        mono[i] += data[i] / numChannels;
      }
    }

    // Downsample to 16 kHz for fast, reliable speech transcription
    const targetRate = 16_000;
    const srcRate = audioBuffer.sampleRate || targetRate;
    const outLength = Math.max(1, Math.round((srcLength * targetRate) / srcRate));
    const resampled = new Float32Array(outLength);
    const ratio = srcLength / outLength;
    for (let i = 0; i < outLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = mono[idx] ?? 0;
      const b = mono[Math.min(idx + 1, srcLength - 1)] ?? a;
      resampled[i] = a + (b - a) * frac;
    }

    // Write 44-byte RIFF/WAVE header + 16-bit PCM samples
    const dataBytes = outLength * 2;
    const wavBuffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(wavBuffer);
    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    let offset = 44;
    for (let i = 0; i < outLength; i++) {
      const clamped = Math.max(-1, Math.min(1, resampled[i]));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }

    // Chunked binary-to-base64 conversion to avoid stack limits on long audio
    const bytes = new Uint8Array(wavBuffer);
    let binary = '';
    const chunkSize = 8192;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      dataUrl: `data:audio/wav;base64,${btoa(binary)}`,
      mimeType: 'audio/wav',
    };
  } catch {
    return null;
  } finally {
    void ctx.close().catch(() => {});
  }
}

export const VoiceCommandBar = forwardRef<VoiceCommandBarHandle, VoiceCommandBarProps>(
  function VoiceCommandBar(
    {
      isOpen,
      onClose,
      onOpenHelp,
      onProcessTranscript,
      onProcessAudioBlob,
      voiceReplyEnabled,
      setVoiceReplyEnabled,
      voiceLang,
      setVoiceLang,
      lastTranscript,
      lastSummary,
      isProcessing,
      isSpeaking,
      onStopSpeaking,
      onSpeakText,
      conversation,
      voiceError,
    },
    ref
  ) {
    const [isListening, setIsListening] = useState(false);
    const [captureMode, setCaptureMode] = useState<'speech' | 'audio'>('speech');
    const [micPermission, setMicPermission] = useState<
      'granted' | 'denied' | 'prompt' | 'unknown'
    >('unknown');
    const [interimText, setInterimText] = useState('');
    const [manualText, setManualText] = useState('');
    const [localMicError, setLocalMicError] = useState<BilingualVoiceError | null>(null);

    const isListeningRef = useRef(false);
    const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const chunksRef = useRef<Blob[]>([]);
    const finalTranscriptRef = useRef('');
    const hasProcessedSessionRef = useRef(false);
    const userStoppedRef = useRef(false);
    const sessionErrorRef = useRef(false);

    const speechApiSupported =
      typeof window !== 'undefined' &&
      ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

    const mediaRecorderSupported =
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';

    const voiceInputSupported = speechApiSupported || mediaRecorderSupported;

    const setListeningState = useCallback((val: boolean) => {
      isListeningRef.current = val;
      setIsListening(val);
    }, []);

    // Check microphone permission status passively only when the Voice panel is opened
    useEffect(() => {
      if (!isOpen) return;
      let mounted = true;
      let statusObj: PermissionStatus | null = null;
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        navigator.permissions
          .query({ name: 'microphone' as PermissionName })
          .then((status) => {
            if (!mounted) return;
            statusObj = status;
            setMicPermission(status.state);
            if (status.state === 'denied') {
              setLocalMicError(buildBilingualError('permission-denied'));
            }
            status.onchange = () => {
              if (!mounted) return;
              setMicPermission(status.state);
              if (status.state === 'granted') {
                setLocalMicError((prev) =>
                  prev?.code === 'permission-denied' ? null : prev
                );
              } else if (status.state === 'denied') {
                setLocalMicError(buildBilingualError('permission-denied'));
              }
            };
          })
          .catch(() => {
            // Safari/Firefox do not expose microphone via permissions.query
          });
      }
      return () => {
        mounted = false;
        if (statusObj) statusObj.onchange = null;
      };
    }, [isOpen]);

    // Clear offline/network errors automatically when connectivity returns
    useEffect(() => {
      if (!isOpen || typeof window === 'undefined') return;
      const handleOnline = () => {
        setLocalMicError((prev) =>
          prev?.code === 'network-offline' || prev?.code === 'network-error' ? null : prev
        );
      };
      const handleOffline = () => {
        if (isListeningRef.current) {
          setLocalMicError(buildBilingualError('network-offline'));
        }
      };
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }, [isOpen]);

    useEffect(() => {
      return () => {
        try {
          recognitionRef.current?.stop();
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          }
        } catch {
          // Safe cleanup
        }
      };
    }, []);

    const stopAllCapture = useCallback(() => {
      userStoppedRef.current = true;
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // Ignore
      }
      setListeningState(false);
    }, [setListeningState]);

    const startMediaRecorder = useCallback(async () => {
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setListeningState(false);
        setLocalMicError(buildBilingualError('insecure-context'));
        return;
      }

      if (!mediaRecorderSupported) {
        setListeningState(false);
        setLocalMicError(buildBilingualError('unsupported-browser'));
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setListeningState(false);
        setLocalMicError(buildBilingualError('network-offline'));
        return;
      }

      let activeStream: MediaStream | null = null;
      try {
        setLocalMicError(null);
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        activeStream = stream;
        setMicPermission('granted');

        const preferredMimeTypes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/ogg;codecs=opus',
          'audio/ogg',
          'audio/mp4',
        ];
        const selectedMimeType =
          typeof MediaRecorder.isTypeSupported === 'function'
            ? preferredMimeTypes.find((type) => MediaRecorder.isTypeSupported(type)) || ''
            : '';

        const recorder = selectedMimeType
          ? new MediaRecorder(stream, { mimeType: selectedMimeType })
          : new MediaRecorder(stream);
        chunksRef.current = [];
        setCaptureMode('audio');

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };

        recorder.onerror = () => {
          stream.getTracks().forEach((t) => t.stop());
          setListeningState(false);
          setLocalMicError(buildBilingualError('capture-failed'));
        };

        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          setListeningState(false);
          const resolvedMimeType =
            chunksRef.current.find((chunk) => chunk.type)?.type ||
            recorder.mimeType ||
            selectedMimeType ||
            'audio/ogg';
          const blob = new Blob(chunksRef.current, { type: resolvedMimeType });
          if (blob.size < 128) {
            if (!userStoppedRef.current) {
              setLocalMicError(buildBilingualError('no-speech'));
            }
            return;
          }
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setLocalMicError(buildBilingualError('network-offline'));
            return;
          }
          void (async () => {
            // Convert Firefox OGG/Opus (or Safari MP4/WebM) to universal 16kHz PCM WAV
            const wavResult = await encodeAudioBlobToWavDataUrl(blob);
            if (wavResult) {
              await onProcessAudioBlob(wavResult.dataUrl, wavResult.mimeType);
              return;
            }
            const reader = new FileReader();
            reader.onerror = () => {
              setLocalMicError(buildBilingualError('capture-failed'));
            };
            reader.onloadend = () => {
              if (typeof reader.result === 'string') {
                void onProcessAudioBlob(reader.result, resolvedMimeType).catch(() => {
                  setLocalMicError(buildBilingualError('network-error'));
                });
              }
            };
            reader.readAsDataURL(blob);
          })().catch(() => {
            setLocalMicError(buildBilingualError('network-error'));
          });
        };

        mediaRecorderRef.current = recorder;
        setListeningState(true);
        recorder.start(250);
      } catch (err) {
        if (activeStream) {
          activeStream.getTracks().forEach((t) => t.stop());
        }
        setListeningState(false);
        const errName = err instanceof DOMException || err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setMicPermission('denied');
          setLocalMicError(buildBilingualError('permission-denied'));
        } else if (errName === 'SecurityError') {
          setLocalMicError(buildBilingualError('insecure-context'));
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setLocalMicError(buildBilingualError('no-microphone'));
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          setLocalMicError(buildBilingualError('mic-busy'));
        } else if (errName === 'NotSupportedError') {
          setLocalMicError(buildBilingualError('unsupported-browser'));
        } else {
          setLocalMicError(buildBilingualError('capture-failed'));
        }
      }
    }, [mediaRecorderSupported, onProcessAudioBlob, setListeningState]);

    const startCapture = useCallback(async () => {
      if (isProcessing || isListeningRef.current) return;
      onStopSpeaking();
      setInterimText('');
      setLocalMicError(null);
      finalTranscriptRef.current = '';
      hasProcessedSessionRef.current = false;
      userStoppedRef.current = false;
      sessionErrorRef.current = false;

      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setLocalMicError(buildBilingualError('insecure-context'));
        return;
      }

      if (!voiceInputSupported) {
        setLocalMicError(buildBilingualError('unsupported-browser'));
        return;
      }

      if (micPermission === 'denied') {
        setLocalMicError(buildBilingualError('permission-denied'));
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setLocalMicError(buildBilingualError('network-offline'));
        return;
      }

      if (speechApiSupported) {
        const Ctor =
          (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance })
            .SpeechRecognition ||
          (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionInstance })
            .webkitSpeechRecognition;
        if (Ctor) {
          try {
            const rec = new Ctor();
            rec.continuous = false;
            rec.interimResults = true;
            rec.lang = voiceLang === 'hi' ? 'hi-IN' : 'en-US';
            let fellBackToAudio = false;

            rec.onresult = (event) => {
              // Recompute cleanly from results[0..length-1] and deduplicate repeated Android segments
              const finalizedParts: string[] = [];
              let interim = '';
              for (let i = 0; i < event.results.length; i++) {
                const res = event.results[i];
                const piece = (res[0]?.transcript || '').trim();
                if (!piece) continue;
                if (res.isFinal) {
                  if (finalizedParts[finalizedParts.length - 1] !== piece) {
                    finalizedParts.push(piece);
                  }
                } else {
                  interim = piece;
                }
              }
              const finalized = finalizedParts.join(' ').trim();
              finalTranscriptRef.current = finalized;
              setInterimText([finalized, interim].filter(Boolean).join(' ').trim());
            };

            rec.onerror = (ev) => {
              sessionErrorRef.current = true;
              setListeningState(false);

              if (ev.error === 'network') {
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                  setLocalMicError(buildBilingualError('network-offline'));
                  return;
                }
                if (mediaRecorderSupported) {
                  fellBackToAudio = true;
                  void startMediaRecorder();
                } else {
                  setLocalMicError(buildBilingualError('network-error'));
                }
                return;
              }

              if (ev.error === 'service-not-allowed' || ev.error === 'language-not-supported') {
                if (mediaRecorderSupported) {
                  fellBackToAudio = true;
                  void startMediaRecorder();
                } else {
                  setLocalMicError(
                    buildBilingualError(
                      ev.error === 'service-not-allowed'
                        ? 'permission-denied'
                        : 'unsupported-browser'
                    )
                  );
                }
                return;
              }

              if (ev.error === 'not-allowed') {
                setMicPermission('denied');
                setLocalMicError(buildBilingualError('permission-denied'));
              } else if (ev.error === 'audio-capture') {
                setLocalMicError(buildBilingualError('no-microphone'));
              } else if (ev.error === 'no-speech') {
                setLocalMicError(buildBilingualError('no-speech'));
              } else if (ev.error === 'aborted') {
                if (!userStoppedRef.current) {
                  setLocalMicError(buildBilingualError('capture-failed'));
                }
              } else {
                setLocalMicError(buildBilingualError('capture-failed'));
              }
            };

            rec.onend = () => {
              if (fellBackToAudio) return;
              setListeningState(false);
              const cleaned = (finalTranscriptRef.current || interimTextRef.current).trim();
              if (cleaned && !hasProcessedSessionRef.current) {
                hasProcessedSessionRef.current = true;
                setInterimText('');
                void onProcessTranscript(cleaned);
              } else if (
                !cleaned &&
                !userStoppedRef.current &&
                !sessionErrorRef.current &&
                !hasProcessedSessionRef.current
              ) {
                setLocalMicError(buildBilingualError('no-speech'));
              }
            };

            setCaptureMode('speech');
            recognitionRef.current = rec;
            setListeningState(true);
            rec.start();
            return;
          } catch {
            setListeningState(false);
          }
        }
      }

      await startMediaRecorder();
    }, [
      isProcessing,
      onStopSpeaking,
      voiceInputSupported,
      micPermission,
      speechApiSupported,
      mediaRecorderSupported,
      voiceLang,
      setListeningState,
      onProcessTranscript,
      startMediaRecorder,
    ]);

    const interimTextRef = useRef('');
    useEffect(() => {
      interimTextRef.current = interimText;
    }, [interimText]);

    useImperativeHandle(
      ref,
      () => ({
        toggleListening: () => {
          if (isListeningRef.current) {
            stopAllCapture();
          } else {
            void startCapture();
          }
        },
        stopListening: () => {
          stopAllCapture();
        },
        isListening: () => isListeningRef.current,
      }),
      [startCapture, stopAllCapture]
    );

    if (!isOpen) return null;

    const effectiveLocalError =
      localMicError || (!voiceInputSupported ? buildBilingualError('unsupported-browser') : null);
    const isNetworkVoiceError =
      Boolean(voiceError) &&
      /failed to fetch|networkerror|load failed|network|offline|timed out|timeout|समय लग रहा/i.test(
        voiceError || ''
      );
    const isAuthVoiceError =
      Boolean(voiceError) &&
      /credentials|permission|rejected|unauthorized|401|403/i.test(voiceError || '');
    const isInputVoiceError =
      Boolean(voiceError) &&
      /audio format|could not be processed|no speech or transcript|unsupported audio|400/i.test(
        voiceError || ''
      );
    const isQuotaVoiceError =
      Boolean(voiceError) && /quota|too many|429|rate limit/i.test(voiceError || '');
    const isUnavailableVoiceError =
      Boolean(voiceError) &&
      /unavailable|not configured|not found|404|502|503/i.test(voiceError || '');
    const normalizedExternalError: BilingualVoiceError | null = voiceError
      ? isNetworkVoiceError
        ? {
            code: 'network-error',
            en: voiceError.includes('समय')
              ? VOICE_ERROR_MESSAGES['network-error'].en
              : voiceError,
            hi: voiceError.includes('समय')
              ? voiceError
              : VOICE_ERROR_MESSAGES['network-error'].hi,
            retryable: true,
          }
        : isAuthVoiceError
        ? {
            code: 'capture-failed',
            en: voiceError,
            hi: 'एआई सेवा की अनुमति या API कुंजी अस्वीकृत हुई (403)। कृपया सर्वर सेटिंग्स जांचें।',
            retryable: false,
          }
        : isInputVoiceError
        ? {
            code: 'capture-failed',
            en: voiceError,
            hi: 'आवाज़ या ऑडियो प्रारूप पढ़ा नहीं जा सका (400)। कृपया फिर से बोलें या नीचे टाइप करें।',
            retryable: true,
          }
        : isQuotaVoiceError
        ? {
            code: 'capture-failed',
            en: voiceError,
            hi: 'एआई कोटा सीमा पूरी हो गई है (429)। कृपया कुछ सेकंड प्रतीक्षा करें और पुनः प्रयास करें।',
            retryable: true,
          }
        : isUnavailableVoiceError
        ? {
            code: 'capture-failed',
            en: voiceError,
            hi: 'अनुरोधित वॉइस एआई मॉडल या सेवा उपलब्ध नहीं है (404/503)। कृपया थोड़ी देर बाद प्रयास करें या नीचे टाइप करें।',
            retryable: true,
          }
        : {
            code: 'capture-failed',
            en: voiceError,
            hi: 'वॉइस कमांड प्रोसेस करने में समस्या आई। कृपया फिर से प्रयास करें।',
            retryable: true,
          }
      : null;

    const displayedError = effectiveLocalError || normalizedExternalError;

    return (
      <section
        aria-label="AI voice agent controller"
        className="bg-white dark:bg-[#0B0F18] border border-cyan-500/40 dark:border-cyan-500/30 rounded-lg p-3 sm:p-4 mb-5 shadow-xs dark:shadow-none"
      >
        <div className="flex flex-col gap-3">
          {/* Row 1: Microphone Start/Stop, Language Selector, Voice Output ON/OFF */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void startCapture()}
                disabled={isProcessing || isListening || !voiceInputSupported}
                aria-pressed={isListening}
                aria-keyshortcuts="Space Control+M"
                className={`group relative inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[40px] rounded-md text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  isListening
                    ? 'bg-cyan-500/15 dark:bg-cyan-500/20 border border-cyan-500/50 text-cyan-700 dark:text-cyan-300'
                    : 'bg-cyan-600 hover:bg-cyan-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 text-white dark:text-slate-950'
                } disabled:opacity-60`}
              >
                {isProcessing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                <span>
                  {isProcessing
                    ? 'Thinking...'
                    : isListening
                    ? captureMode === 'audio'
                      ? 'Recording...'
                      : 'Listening...'
                    : 'Start Mic'}
                </span>
                {!isProcessing && !isListening && (
                  <ShortcutLegend
                    keys="Space"
                    className="hidden sm:inline-flex border-white/30 dark:border-slate-900/30 bg-white/15 dark:bg-slate-950/15 text-white dark:text-slate-950 group-hover:border-white/50 dark:group-hover:border-slate-900/50 group-hover:text-white dark:group-hover:text-slate-950"
                  />
                )}
                <ShortcutTooltip
                  label="Start / Toggle Mic"
                  shortcut="Space / Ctrl+M"
                  position="top"
                  align="left"
                />
              </button>

              <button
                type="button"
                onClick={stopAllCapture}
                disabled={!isListening}
                aria-label="Stop microphone"
                aria-keyshortcuts="Escape"
                className="group relative inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-md border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-xs font-semibold text-rose-700 dark:text-rose-300 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{captureMode === 'audio' && isListening ? 'Stop & Send' : 'Stop'}</span>
                <ShortcutLegend
                  keys="Esc"
                  className="hidden sm:inline-flex border-rose-300 dark:border-rose-500/30 text-rose-700 dark:text-rose-300/90 group-hover:border-rose-400/60 group-hover:text-rose-800 dark:group-hover:text-rose-200"
                />
                <ShortcutTooltip
                  label="Stop Listening"
                  shortcut="Esc"
                  position="top"
                  align="center"
                />
              </button>

              <div
                className="inline-flex items-center p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#07090E]"
                role="group"
                aria-label="Speech recognition language"
              >
                <span className="pl-2 pr-1 text-cyan-600 dark:text-cyan-400 hidden sm:inline-flex">
                  <Globe className="w-3.5 h-3.5" />
                </span>
                <button
                  type="button"
                  onClick={() => setVoiceLang('hi')}
                  className={`px-2.5 py-1.5 rounded text-xs font-mono font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    voiceLang === 'hi'
                      ? 'bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  हिन्दी (HI)
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceLang('en')}
                  className={`px-2.5 py-1.5 rounded text-xs font-mono font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    voiceLang === 'en'
                      ? 'bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !voiceReplyEnabled;
                  setVoiceReplyEnabled(next);
                  if (!next) onStopSpeaking();
                }}
                aria-pressed={voiceReplyEnabled}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  voiceReplyEnabled
                    ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#07090E] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {voiceReplyEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>Voice {voiceReplyEnabled ? 'ON' : 'OFF'}</span>
              </button>

              {isSpeaking && (
                <button
                  type="button"
                  onClick={onStopSpeaking}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-md border border-amber-400/50 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 hover:bg-amber-100 dark:hover:bg-amber-500/20 text-xs font-medium text-amber-700 dark:text-amber-300 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Mute</span>
                </button>
              )}

              {onOpenHelp && (
                <button
                  type="button"
                  onClick={onOpenHelp}
                  aria-label="Open Help Guide"
                  aria-keyshortcuts="? F1"
                  className="group relative inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07090E] hover:border-cyan-500/40 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                  <span>Help</span>
                  <ShortcutLegend keys="?" />
                  <ShortcutTooltip
                    label="Help Guide"
                    shortcut="? / F1"
                    position="top"
                    align="right"
                  />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  stopAllCapture();
                  onStopSpeaking();
                  onClose();
                }}
                className="px-2.5 py-2 min-h-[40px] text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
              >
                Hide
              </button>
            </div>
          </div>

          {/* Row 2: Text / Manual AI Command Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualText.trim() || isProcessing) return;
              void onProcessTranscript(manualText.trim());
              setManualText('');
            }}
            className="w-full flex items-center gap-2 min-w-0"
          >
            <input
              type="text"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder={
                voiceLang === 'hi'
                  ? 'बोलिए या लिखिए (जैसे: 2 + 2 कितना होता है, 25 का स्क्वायर)'
                  : 'Speak or type a command (e.g. what is 2 + 2, sqrt of 144)'
              }
              aria-label="Ask AI voice agent"
              className="flex-1 min-w-0 bg-slate-50 dark:bg-[#07090E] border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 min-h-[40px] text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={isProcessing || !manualText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-[#111827] hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>Ask</span>
            </button>
          </form>
        </div>

        {(isListening ||
          interimText ||
          conversation.length > 0 ||
          lastTranscript ||
          lastSummary ||
          displayedError ||
          micPermission === 'denied') && (
          <div
            aria-live="polite"
            className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-2 text-xs"
          >
            {isListening && (
              <div className="font-mono text-amber-600 dark:text-amber-300">
                {captureMode === 'audio'
                  ? voiceLang === 'hi'
                    ? 'ऑडियो रिकॉर्ड हो रहा है... स्पष्ट बोलें और "Stop & Send" दबाएं।'
                    : 'Recording audio... Speak clearly and tap "Stop & Send".'
                  : interimText
                  ? `${voiceLang === 'hi' ? 'सुन रहा हूँ' : 'Listening'}: "${interimText}"`
                  : voiceLang === 'hi'
                  ? 'सुन रहा हूँ... बोलिए (जैसे: "2 + 2 कितना होता है")'
                  : 'Listening... speak your math or question.'}
              </div>
            )}

            {conversation.length > 0 ? (
              <div className="space-y-1.5 max-h-80 overflow-y-auto pr-0.5">
                {conversation.slice(-2).map((turn) => (
                  <div
                    key={turn.id}
                    className={`flex items-start justify-between gap-3 px-3 py-2 rounded border ${
                      turn.role === 'user'
                        ? 'bg-slate-50 dark:bg-[#07090E] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                        : 'bg-cyan-50 dark:bg-cyan-950/20 border-cyan-200 dark:border-cyan-500/30 text-cyan-900 dark:text-cyan-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-2">
                        {turn.role === 'user' ? 'You:' : 'AI Agent:'}
                      </span>
                      <span
                        className={
                          turn.role === 'assistant' &&
                          /^-?[0-9.,eE+∞-]+$/.test(turn.text.trim())
                            ? 'font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums break-words'
                            : 'whitespace-pre-line break-words leading-relaxed'
                        }
                      >
                        {turn.text}
                      </span>
                    </div>
                    {turn.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => onSpeakText(turn.text, turn.language)}
                        title="Replay spoken response"
                        className="p-1.5 rounded hover:bg-cyan-500/15 dark:hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 shrink-0 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <>
                {!isListening && lastTranscript && (
                  <div className="text-slate-700 dark:text-slate-300">
                    You: <span className="font-mono text-slate-900 dark:text-white">&ldquo;{lastTranscript}&rdquo;</span>
                  </div>
                )}
                {lastSummary && <div className="text-cyan-700 dark:text-cyan-300 font-mono">AI Agent: {lastSummary}</div>}
              </>
            )}

            {displayedError && (
              <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900/50 rounded-md px-3 py-2.5"
                role="alert"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium leading-snug">
                      {voiceLang === 'hi' ? displayedError.hi : displayedError.en}
                    </p>
                    <p className="text-[11px] text-rose-600/90 dark:text-rose-400/90 leading-snug">
                      {voiceLang === 'hi' ? displayedError.en : displayedError.hi}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  {displayedError.retryable && voiceInputSupported && (
                    <button
                      type="button"
                      onClick={() => {
                        if (micPermission === 'denied' && navigator.permissions?.query) {
                          navigator.permissions
                            .query({ name: 'microphone' as PermissionName })
                            .then((status) => {
                              setMicPermission(status.state);
                              if (status.state === 'granted') {
                                void startCapture();
                              } else {
                                setLocalMicError(buildBilingualError('permission-denied'));
                              }
                            })
                            .catch(() => {
                              setMicPermission('unknown');
                              void startCapture();
                            });
                          return;
                        }
                        void startCapture();
                      }}
                      disabled={isProcessing || isListening}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-300 dark:border-rose-700/70 bg-white dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-xs font-medium text-rose-700 dark:text-rose-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{voiceLang === 'hi' ? 'पुनः प्रयास' : 'Retry'}</span>
                    </button>
                  )}
                  {localMicError && (
                    <button
                      type="button"
                      onClick={() => setLocalMicError(null)}
                      aria-label={voiceLang === 'hi' ? 'त्रुटि बंद करें' : 'Dismiss error'}
                      className="p-1 rounded hover:bg-rose-200/60 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-300 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
);
