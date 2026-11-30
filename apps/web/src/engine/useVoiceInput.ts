import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionEventLike {
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type RecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function useVoiceInput({
  lang = 'zh-CN',
  onStart,
  onFinal,
}: {
  lang?: string;
  onStart?: () => void;
  onFinal: (text: string) => void;
}) {
  const [supported] = useState(() => Boolean(getRecognitionCtor()));
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const finalBufferRef = useRef('');
  const onStartRef = useRef(onStart);
  const onFinalRef = useRef(onFinal);
  onStartRef.current = onStart;
  onFinalRef.current = onFinal;

  const stop = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setError('当前浏览器暂不支持语音识别，建议使用 Chrome / Edge');
      return;
    }

    setError(null);
    setInterim('');
    finalBufferRef.current = '';
    onStartRef.current?.();

    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      let finalized = '';
      let partial = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = res[0]?.transcript ?? '';
        if (res.isFinal) finalized += txt;
        else partial += txt;
      }
      finalBufferRef.current = finalized || partial;
      setInterim(finalized + partial);
    };

    rec.onerror = (ev) => {
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setError(`语音识别失败 (${ev.error})`);
      }
      setListening(false);
    };

    rec.onend = () => {
      setListening(false);
      const text = finalBufferRef.current.trim();
      setInterim('');
      if (text) {
        onFinalRef.current(text);
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [lang]);

  const toggle = useCallback(() => {
    if (listening) stop();
    else start();
  }, [listening, start, stop]);

  useEffect(() => () => recRef.current?.stop(), []);

  return { supported, listening, interim, error, start, stop, toggle };
}
