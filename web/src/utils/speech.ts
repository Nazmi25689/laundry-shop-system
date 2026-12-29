interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [alt: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return typeof window !== 'undefined' && getSpeechCtor() !== null;
}

export interface SpeechController {
  stop: () => void;
}

/**
 * Start Chinese voice recognition (zh-CN) with live interim callback.
 * Gracefully explains how to use system keyboard voice input when browser API is unavailable.
 */
export function startChineseSpeech(callbacks: {
  onTranscript: (finalChunk: string, interimText: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): SpeechController | null {
  const Ctor = getSpeechCtor();
  if (!Ctor) {
    callbacks.onError('当前浏览器暂不支持网页直录语音，可直接点手机输入法自带的「麦克风」语音输入');
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = 'zh-CN';
  recognition.continuous = false;
  recognition.interimResults = true;

  recognition.onresult = (event) => {
    let finalChunk = '';
    let interimText = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const text = res[0]?.transcript || '';
      if (res.isFinal) {
        finalChunk += text;
      } else {
        interimText += text;
      }
    }
    callbacks.onTranscript(finalChunk, interimText);
  };

  recognition.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      callbacks.onError('未开启麦克风权限，请在浏览器弹窗点击允许，或直接用手机输入法语音键');
    } else if (event.error === 'no-speech') {
      callbacks.onError('没有听到声音，请靠近麦克风再试一次');
    } else {
      callbacks.onError('语音识别暂时不可用，可直接手工输入或使用手机输入法语音键');
    }
  };

  recognition.onend = () => {
    callbacks.onEnd();
  };

  try {
    recognition.start();
    return {
      stop: () => {
        try {
          recognition.stop();
        } catch {
          // ignore
        }
      },
    };
  } catch {
    callbacks.onError('启动语音识别失败，请改用手工或输入法语音输入');
    return null;
  }
}
