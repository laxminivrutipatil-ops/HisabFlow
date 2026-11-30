import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  X,
  AlertCircle,
  ArrowRight,
  RotateCcw,
  Radio,
  Square,
} from 'lucide-react';
import {
  ChatMessage,
  Customer,
  ExpenseCategory,
  LangMode,
  PaymentMode,
  StoreData,
  TransactionDraft,
} from '../types/hisab.ts';
import {
  calculatePaymentCollectionFigures,
  calculateSaleFigures,
  computeReportsSummary,
  formatINR,
} from '../utils/calculations.ts';
import {
  processParsedUtterance,
  shouldAutomaticallyCommitDraft,
} from '../utils/assistantEngine.ts';
import { detectUtteranceLanguage } from '../utils/localParser.ts';
import {
  createCustomer,
  fetchStore,
  interpretUtterance,
  isAbortError,
  saveExpense,
  saveTransaction,
  synthesizeSpeechWithServer,
  transcribeAudioWithServer,
} from '../services/api.ts';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type VoiceStage =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'understanding'
  | 'waiting_confirmation'
  | 'speaking'
  | 'saving';

interface VoiceAssistantViewProps {
  store: StoreData;
  geminiConfigured: boolean;
  onStoreUpdate: (nextStore: StoreData) => void;
  onOpenCustomerKhata: (customerId: string) => void;
}

const SAMPLE_PROMPTS: { label: string; lang: LangMode; text: string }[] = [
  {
    label: 'Kannada Sale',
    lang: 'kn',
    text: 'ರಾಹುಲ್ 500 ರೂಪಾಯಿ ಅಕ್ಕಿ ತೆಗೆದುಕೊಂಡಿದ್ದಾನೆ ಮತ್ತು 1000 ರೂಪಾಯಿಯ ಎರಡು ಏಲಕ್ಕಿ ಪ್ಯಾಕೆಟ್ ತೆಗೆದುಕೊಂಡಿದ್ದಾನೆ. ಒಟ್ಟು 500 ರೂಪಾಯಿ ಕೊಟ್ಟಿದ್ದಾನೆ. ಉಳಿದ ಹಣ ಖಾತೆಗೆ ಹಾಕಿ, ಎಷ್ಟು ಬಾಕಿ ಇದೆ ಹೇಳು.',
  },
  {
    label: 'Marathi Sale',
    lang: 'mr',
    text: 'राहुलने प्रत्येकी १००० रुपयांचे तीन तेलाचे पॅकेट घेतले. त्याने ५०० रुपये दिले आहेत. राहिलेले त्याच्या खात्यावर टाका आणि किती बाकी आहे सांगा.',
  },
  {
    label: 'Marathi Account',
    lang: 'mr',
    text: 'एक नवीन अकाउंट ओपन कर आणि त्याचं नाव ठेव पूजा. त्याने 1500 चं सामान घेतलंय, 500 रुपये पे केलेत, 1000 रुपये उरलेत जे ती उद्या देणार आहे. हे अकाउंटमध्ये सेव्ह कर.',
  },
  {
    label: 'Kanglish (kn+en)',
    lang: 'kanglish',
    text: 'Rahul 500 rupees akki togdana, 1000 rupees eradu yelakki packet togdana, total 500 pay madana. Remaining amount khatige haki, balance eshtu ide helu.',
  },
  {
    label: 'Minglish (mr+en)',
    lang: 'minglish',
    text: 'Rahul-ne 500 rupaye tandul ghetle ani 1000 rupaye don oil packet ghetle. Tyane 500 dile. Urlele khatyat taka.',
  },
  {
    label: 'English 3-Action',
    lang: 'en',
    text: 'Rahul has bought three packs of oil at ₹1,000 per pack. He has already paid ₹500. Add whatever is left to his khata and tell me how much he still owes.',
  },
  {
    label: 'Marathi Balance',
    lang: 'mr',
    text: 'राहुलचा किती बाकी आहे?',
  },
  {
    label: 'Kannada Balance',
    lang: 'kn',
    text: 'ರಾಹುಲ್ ಎಷ್ಟು ಕೊಡಬೇಕು?',
  },
  { label: 'Missing Info', lang: 'en', text: 'Rahul bought rice.' },
  { label: 'Duplicate Name', lang: 'en', text: 'Suresh bought 2 kg sugar and paid 40' },
  { label: 'Today Sales', lang: 'en', text: "What were today's sales?" },
  { label: 'Rent Expense', lang: 'en', text: 'Record rent expense 5000' },
];

function langToBcp47(lang: LangMode): 'kn-IN' | 'mr-IN' | 'en-IN' {
  if (lang === 'kn') return 'kn-IN';
  if (lang === 'mr') return 'mr-IN';
  return 'en-IN';
}

function langToDisplayLabel(lang: LangMode): string {
  switch (lang) {
    case 'kn':
      return 'Kannada';
    case 'mr':
      return 'Marathi';
    case 'kanglish':
      return 'Mixed kn+en';
    case 'minglish':
      return 'Mixed mr+en';
    default:
      return 'English';
  }
}

function formatPaymentMethodLabel(mode: PaymentMode, creditAdded?: number): string {
  if ((creditAdded ?? 0) > 0 && mode !== 'credit') {
    return `${mode.toUpperCase()} + Khata Credit`;
  }
  switch (mode) {
    case 'upi':
      return 'UPI';
    case 'credit':
      return 'Khata Credit';
    case 'partial':
      return 'Partial Cash + Khata';
    default:
      return 'Cash';
  }
}

function autoSaveNotice(lang: LangMode): string {
  if (lang === 'kn') {
    return 'ಈ ಸಂಭಾಷಣೆಗೆ ಸ್ವಯಂ-ಉಳಿಸುವಿಕೆ ಸಕ್ರಿಯವಾಗಿದೆ. ಮುಂದಿನ ಸಂಪೂರ್ಣ ಮಾರಾಟ, ಪಾವತಿ, ಗ್ರಾಹಕ ಖಾತೆ ಮತ್ತು ಖರ್ಚು ನಮೂದುಗಳು ಮತ್ತೊಮ್ಮೆ ದೃಢೀಕರಣ ಕೇಳದೆ ಉಳಿಯುತ್ತವೆ. ವಿವರಗಳು ಕಡಿಮೆ ಇದ್ದರೆ ನಾನು ಇನ್ನೂ ಕೇಳುತ್ತೇನೆ.';
  }
  if (lang === 'mr') {
    return 'या संभाषणासाठी ऑटो-सेव्ह सुरू आहे. पुढील पूर्ण विक्री, पेमेंट, ग्राहक खाते आणि खर्च नोंदी पुन्हा पुष्टी न विचारता सेव्ह होतील. माहिती अपुरी असल्यास मी तरीही विचारेन.';
  }
  if (lang === 'kanglish') {
    return 'Ee conversation-ge auto-save on aagide. Mundina complete sales, payments, customer accounts mattu expenses nimma confirmation illade save aaguttave. Details kammi idre nanu innu keluttene.';
  }
  if (lang === 'minglish') {
    return 'Ya conversation-sathi auto-save suru ahe. Pudhil complete sales, payments, customer accounts ani expenses punha confirmation na vicharta save hotil. Mahiti kami asel tar mi vicharen.';
  }
  return 'Auto-save is on for this conversation. Future complete sales, payments, customer accounts, and expenses will be saved without asking again. I will still ask when details are missing.';
}

export const VoiceAssistantView: React.FC<VoiceAssistantViewProps> = ({
  store,
  geminiConfigured,
  onStoreUpdate,
  onOpenCustomerKhata,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: 'Namaskara / Namaskar. Press Speak and talk naturally in Kannada (ಕನ್ನಡ), Marathi (मराठी), mixed Kannada/Marathi-English, or English. Language is detected automatically for each recording — or type below. After your first confirmed entry, later complete entries save automatically for this conversation.',
      kannadaText:
        'ನಮಸ್ಕಾರ — ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ. | नमस्कार — मराठीत बोला किंवा टाइप करा.',
      timestamp: new Date().toISOString(),
      status: 'info',
    },
  ]);

  const [inputText, setInputText] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechLang, setSpeechLang] = useState<LangMode>('kn');
  const [interactionMode, setInteractionMode] = useState<'push_to_talk' | 'continuous'>('push_to_talk');
  const [continuousActive, setContinuousActive] = useState(false);
  const [autoSendVoice, setAutoSendVoice] = useState(true);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [captureMode, setCaptureMode] = useState<'browser' | 'gemini'>(
    geminiConfigured ? 'gemini' : 'browser'
  );
  const [userPickedCaptureMode, setUserPickedCaptureMode] = useState(false);
  const [voiceStage, setVoiceStage] = useState<VoiceStage>('idle');
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [browserTtsVoices, setBrowserTtsVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [parserBadge, setParserBadge] = useState<string>(
    geminiConfigured ? 'AI Language Understanding + Deterministic Ledger' : 'Built-in Multilingual Fallback + Ledger'
  );

  const [activeDraft, setActiveDraft] = useState<TransactionDraft | null>(null);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editTotalAmount, setEditTotalAmount] = useState('');
  const [editAmountPaid, setEditAmountPaid] = useState('');
  const [editPaymentMode, setEditPaymentMode] = useState<PaymentMode>('cash');
  const [editExpenseTitle, setEditExpenseTitle] = useState('');
  const [editExpenseCategory, setEditExpenseCategory] = useState<ExpenseCategory>('Other');
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null);

  // Refs to guard concurrency, stale requests, and async continuous conversation loops
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const micSessionLockRef = useRef<boolean>(false);
  const savingDraftLockRef = useRef<string | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastAudioSignatureRef = useRef<string | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const recordingLimitTimerRef = useRef<number | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const latestTranscriptRef = useRef<string>('');
  const latestRequestIdRef = useRef<number>(0);
  const interpretAbortRef = useRef<AbortController | null>(null);
  const continuousActiveRef = useRef<boolean>(false);
  const consecutiveSilenceRef = useRef<number>(0);
  const storeRef = useRef<StoreData>(store);
  const activeDraftRef = useRef<TransactionDraft | null>(activeDraft);
  const autoSaveEnabledRef = useRef<boolean>(false);
  const activeCustomerContextRef = useRef<{ id?: string; name: string } | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const speechLangRef = useRef<LangMode>(speechLang);
  const interactionModeRef = useRef<'push_to_talk' | 'continuous'>(interactionMode);
  const voiceReplyEnabledRef = useRef<boolean>(voiceReplyEnabled);
  const captureModeRef = useRef<'browser' | 'gemini'>(captureMode);
  const geminiConfiguredRef = useRef<boolean>(geminiConfigured);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    storeRef.current = store;
  }, [store]);
  useEffect(() => {
    activeDraftRef.current = activeDraft;
  }, [activeDraft]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    speechLangRef.current = speechLang;
  }, [speechLang]);
  useEffect(() => {
    interactionModeRef.current = interactionMode;
  }, [interactionMode]);
  useEffect(() => {
    voiceReplyEnabledRef.current = voiceReplyEnabled;
  }, [voiceReplyEnabled]);
  useEffect(() => {
    captureModeRef.current = captureMode;
  }, [captureMode]);
  useEffect(() => {
    geminiConfiguredRef.current = geminiConfigured;
  }, [geminiConfigured]);

  const speechApiSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  const selectedBcp47 = langToBcp47(speechLang);
  const hasNativeTtsVoice = useMemo(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const prefix = selectedBcp47.split('-')[0].toLowerCase();
    return browserTtsVoices.some((v) => v.lang.toLowerCase().startsWith(prefix));
  }, [browserTtsVoices, selectedBcp47]);

  useEffect(() => {
    setParserBadge(
      geminiConfigured
        ? 'AI Language Understanding + Deterministic Ledger'
        : 'Built-in Multilingual Fallback + Ledger'
    );
    if (geminiConfigured && !userPickedCaptureMode) {
      setCaptureMode('gemini');
    }
  }, [geminiConfigured, userPickedCaptureMode]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const refreshVoices = () => {
        const list = window.speechSynthesis.getVoices();
        if (list.length > 0) setBrowserTtsVoices(list);
      };
      refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
      };
    }
  }, []);

  useEffect(() => {
    return () => {
      continuousActiveRef.current = false;
      interpretAbortRef.current?.abort();
      if (meterRafRef.current !== null) cancelAnimationFrame(meterRafRef.current);
      if (audioContextRef.current) {
        void audioContextRef.current.close().catch(() => {});
      }
      if (activeStreamRef.current) {
        activeStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, activeDraft, isListening, isProcessing]);

  const stopSpeaking = () => {
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.currentTime = 0;
      } catch {
        // Ignore
      }
      ttsAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    setIsSpeaking(false);
    if (activeDraftRef.current?.stage === 'ready_to_confirm') {
      setVoiceStage('waiting_confirmation');
    } else {
      setVoiceStage('idle');
    }
  };

  const stopAllVoiceActivity = () => {
    continuousActiveRef.current = false;
    setContinuousActive(false);
    consecutiveSilenceRef.current = 0;
    stopSpeaking();
    stopListening();
    if (interpretAbortRef.current) {
      interpretAbortRef.current.abort();
      interpretAbortRef.current = null;
      latestRequestIdRef.current += 1;
      setIsProcessing(false);
    }
    setVoiceStage(
      activeDraftRef.current?.stage === 'ready_to_confirm' ? 'waiting_confirmation' : 'idle'
    );
  };

  const resumeListeningIfContinuous = () => {
    if (
      !continuousActiveRef.current ||
      interactionModeRef.current !== 'continuous' ||
      savingDraftLockRef.current !== null
    ) {
      return;
    }
    window.setTimeout(() => {
      if (
        !continuousActiveRef.current ||
        interactionModeRef.current !== 'continuous' ||
        micSessionLockRef.current ||
        isProcessing
      ) {
        return;
      }
      if (captureModeRef.current === 'gemini' && geminiConfiguredRef.current) {
        void startGeminiAudioRecording();
      } else {
        void startBrowserSpeechRecognition();
      }
    }, 350);
  };

  const speakResponse = async (text: string, responseLang: LangMode): Promise<void> => {
    if (!voiceReplyEnabledRef.current || !text) return;
    stopSpeaking();
    setIsSpeaking(true);
    setVoiceStage('speaking');

    if (geminiConfiguredRef.current) {
      try {
        const audioUrl = await synthesizeSpeechWithServer(text);
        await new Promise<void>((resolve) => {
          const audio = new Audio(audioUrl);
          ttsAudioRef.current = audio;
          const done = () => {
            if (ttsAudioRef.current === audio) ttsAudioRef.current = null;
            setIsSpeaking(false);
            resolve();
          };
          audio.onended = done;
          audio.onerror = done;
          audio.play().catch(done);
        });
        setVoiceStage(
          activeDraftRef.current?.stage === 'ready_to_confirm' ? 'waiting_confirmation' : 'idle'
        );
        return;
      } catch {
        // Fallback to browser SpeechSynthesis below
      }
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      await new Promise<void>((resolve) => {
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          const voices = window.speechSynthesis.getVoices();
          const targetLang = langToBcp47(responseLang);
          const langPrefix = targetLang.split('-')[0].toLowerCase();
          const matchedVoice =
            voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
            voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
            (responseLang === 'mr'
              ? voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
              : undefined) ||
            voices.find((v) => v.lang.toLowerCase().startsWith('en'));
          if (matchedVoice) utterance.voice = matchedVoice;
          utterance.lang = matchedVoice?.lang || targetLang;
          utterance.rate = 0.98;
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            setIsSpeaking(false);
            resolve();
          };
          utterance.onend = finish;
          utterance.onerror = finish;
          // Guard against browsers where SpeechSynthesis never fires onend
          window.setTimeout(finish, Math.min(18000, Math.max(3500, text.length * 85)));
          window.speechSynthesis.speak(utterance);
        } catch {
          setIsSpeaking(false);
          resolve();
        }
      });
    } else {
      setIsSpeaking(false);
    }

    setVoiceStage(
      activeDraftRef.current?.stage === 'ready_to_confirm' ? 'waiting_confirmation' : 'idle'
    );
  };

  const appendMessage = (msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    setMessages((prev) => [
      ...prev,
      {
        ...msg,
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  const commitDraft = async (draftToSave: TransactionDraft) => {
    if (savingDraftLockRef.current === draftToSave.draftId || savingDraftId === draftToSave.draftId) {
      return;
    }
    savingDraftLockRef.current = draftToSave.draftId;
    setSavingDraftId(draftToSave.draftId);
    setVoiceStage('saving');

    try {
      if (draftToSave.kind === 'customer') {
        const result = await createCustomer({
          name: draftToSave.customerName || '',
          phone: draftToSave.customerPhone || '',
          notes: 'Created via voice assistant',
          balance: draftToSave.openingBalance || 0,
        });
        onStoreUpdate(result.store);
        setActiveDraft(null); setEditingDraftId(null);
        const reply = `Customer account created for ${result.customer.name}. Opening khata balance: ${formatINR(result.customer.balance)}. ${result.customer.phone ? `Mobile: ${result.customer.phone}.` : 'No mobile number was saved.'}`;
        appendMessage({ role: 'assistant', text: reply, relatedCustomerId: result.customer.id, status: 'saved' });
        await speakResponse(reply, draftToSave.language);
        resumeListeningIfContinuous();
        return;
      }

      if (draftToSave.kind === 'expense') {
        const res = await saveExpense({
          idempotencyKey: draftToSave.draftId,
          title: draftToSave.expenseTitle || 'Shop Expense',
          category: draftToSave.expenseCategory || 'Other',
          amount: draftToSave.expenseAmount || 0,
          paymentMode: draftToSave.paymentMode === 'upi' ? 'upi' : 'cash',
          source: 'voice',
        });
        onStoreUpdate(res.store);
        setActiveDraft(null);
        setEditingDraftId(null);

        const lang = draftToSave.language;
        const reply = res.duplicate
          ? lang === 'kn'
            ? 'ಈ ಖರ್ಚು ಈಗಾಗಲೇ ಸೇವ್ ಆಗಿದೆ.'
            : lang === 'mr'
            ? 'हा खर्च आधीच सेव्ह केलेला आहे.'
            : lang === 'kanglish'
            ? 'Ee expense aagle save aagide.'
            : lang === 'minglish'
            ? 'Ha kharch adhich save zala ahe.'
            : 'This expense was already saved.'
          : lang === 'kn'
          ? `ಖರ್ಚು ಸೇವ್ ಆಗಿದೆ: ${draftToSave.expenseTitle} (${formatINR(draftToSave.expenseAmount || 0)}).`
          : lang === 'mr'
          ? `खर्च सेव्ह झाला: ${draftToSave.expenseTitle} (${formatINR(draftToSave.expenseAmount || 0)}).`
          : lang === 'kanglish'
          ? `Expense save aaytu: ${draftToSave.expenseTitle} (${formatINR(draftToSave.expenseAmount || 0)}).`
          : lang === 'minglish'
          ? `Expense save zala: ${draftToSave.expenseTitle} (${formatINR(draftToSave.expenseAmount || 0)}).`
          : `Expense saved: ${draftToSave.expenseTitle} for ${formatINR(draftToSave.expenseAmount || 0)}.`;
        appendMessage({ role: 'assistant', text: reply, status: 'saved' });
        await speakResponse(reply, lang);
        resumeListeningIfContinuous();
        return;
      }

      if (draftToSave.kind === 'payment') {
        const res = await saveTransaction({
          idempotencyKey: draftToSave.draftId,
          type: 'payment',
          customerId: draftToSave.customerId,
          customerName: draftToSave.customerName || '',
          amountPaid: draftToSave.amountPaid || 0,
          paymentMode: draftToSave.paymentMode,
          source: 'voice',
          rawInput: draftToSave.rawInput,
        });
        const refreshed = await fetchStore();
        const persistedStore = refreshed.backendAvailable ? refreshed.store : res.store;
        const persistedCust = persistedStore.customers.find(
          (c) =>
            (res.transaction.customerId && c.id === res.transaction.customerId) ||
            c.name.trim().toLowerCase() === res.transaction.customerName.trim().toLowerCase()
        );
        const persistedBalance = persistedCust ? persistedCust.balance : res.transaction.newBalance;

        onStoreUpdate(persistedStore);
        setActiveDraft(null);
        setEditingDraftId(null);

        const lang = draftToSave.language;
        const reply = res.duplicate
          ? lang === 'kn'
            ? 'ಈ ಪಾವತಿ ಈಗಾಗಲೇ ದಾಖಲಾಗಿದೆ.'
            : lang === 'mr'
            ? 'हे पेमेंट आधीच नोंदवलेले आहे.'
            : lang === 'kanglish'
            ? 'Ee payment aagle record aagide.'
            : lang === 'minglish'
            ? 'He payment adhich record zale ahe.'
            : 'This payment was already recorded.'
          : lang === 'kn'
          ? `${res.transaction.customerName} ಅವರ ${formatINR(res.transaction.amountPaid)} ಪಾವತಿ ಸೇವ್ ಆಗಿದೆ. ಹೊಸ ಖಾತಾ ಬಾಕಿ: ${formatINR(persistedBalance)}.`
          : lang === 'mr'
          ? `${res.transaction.customerName} यांचे ${formatINR(res.transaction.amountPaid)} पेमेंट सेव्ह झाले. नवीन खाते बाकी: ${formatINR(persistedBalance)}.`
          : lang === 'kanglish'
          ? `${res.transaction.customerName} avara ${formatINR(res.transaction.amountPaid)} payment save aaytu. Hosa balance: ${formatINR(persistedBalance)}.`
          : lang === 'minglish'
          ? `${res.transaction.customerName}-che ${formatINR(res.transaction.amountPaid)} payment save zale. Navin khata baki: ${formatINR(persistedBalance)}.`
          : `The payment of ${formatINR(res.transaction.amountPaid)} from ${res.transaction.customerName} has been saved. Updated khata balance: ${formatINR(persistedBalance)}.`;
        appendMessage({
          role: 'assistant',
          text: reply,
          relatedCustomerId: res.transaction.customerId,
          status: 'saved',
        });
        await speakResponse(reply, lang);
        resumeListeningIfContinuous();
        return;
      }

      // Sale transaction
      const saleItems =
        draftToSave.items && draftToSave.items.length > 0
          ? draftToSave.items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              quantity: it.quantity,
              unit: it.unit,
              unitPrice: it.unitPrice,
              totalPrice: it.totalPrice || 0,
            }))
          : undefined;

      const res = await saveTransaction({
        idempotencyKey: draftToSave.draftId,
        type: 'sale',
        customerId: draftToSave.customerId,
        customerName: draftToSave.customerName || 'Walk-in Customer',
        customerPhone: draftToSave.customerPhone,
        isWalkIn: draftToSave.isWalkIn,
        productId: draftToSave.productId,
        productName: draftToSave.productName,
        quantity: draftToSave.quantity,
        unit: draftToSave.unit,
        unitPrice: draftToSave.unitPrice,
        explicitTotal: draftToSave.explicitTotal,
        totalAmount: draftToSave.totalAmount,
        items: saleItems,
        amountPaid: draftToSave.amountPaid ?? 0,
        paymentMode: draftToSave.paymentMode,
        notes: draftToSave.expectedPaymentNote
          ? `Expected payment: ${draftToSave.expectedPaymentNote}`
          : undefined,
        source: 'voice',
        rawInput: draftToSave.rawInput,
      });

      const refreshed = await fetchStore();
      const persistedStore = refreshed.backendAvailable ? refreshed.store : res.store;
      const persistedCust = persistedStore.customers.find(
        (c) =>
          (res.transaction.customerId && c.id === res.transaction.customerId) ||
          c.name.trim().toLowerCase() === res.transaction.customerName.trim().toLowerCase()
      );
      const persistedBalance = persistedCust ? persistedCust.balance : res.transaction.newBalance;
      if (persistedCust) {
        activeCustomerContextRef.current = { id: persistedCust.id, name: persistedCust.name };
      }

      onStoreUpdate(persistedStore);
      setActiveDraft(null);
      setEditingDraftId(null);

      const lang = draftToSave.language;
      const reply = res.duplicate
        ? lang === 'kn'
          ? 'ಈ ವಹಿವಾಟು ಈಗಾಗಲೇ ಸೇವ್ ಆಗಿದೆ.'
          : lang === 'mr'
          ? 'हा व्यवहार आधीच सेव्ह केलेला आहे.'
          : lang === 'kanglish'
          ? 'Ee transaction aagle save aagide.'
          : lang === 'minglish'
          ? 'Ha vyavahar adhich save zala ahe.'
          : 'This transaction was already saved (duplicate prevented).'
        : res.transaction.creditAdded > 0
        ? lang === 'kn'
          ? `${res.transaction.customerName} ಅವರ ಖಾತೆಗೆ ${formatINR(res.transaction.creditAdded)} ಸೇರಿಸಲಾಗಿದೆ. ಒಟ್ಟು ಬಾಕಿ ${formatINR(persistedBalance)} ಆಗಿದೆ.`
          : lang === 'mr'
          ? `${res.transaction.customerName} यांच्या खात्यावर ${formatINR(res.transaction.creditAdded)} जोडले आहेत. एकूण बाकी ${formatINR(persistedBalance)} आहे.`
          : lang === 'kanglish'
          ? `${formatINR(res.transaction.creditAdded)} annu ${res.transaction.customerName} khata-ge add madidini. Total outstanding balance ${formatINR(persistedBalance)} aagide.`
          : lang === 'minglish'
          ? `${res.transaction.customerName}-chya khatyat ${formatINR(res.transaction.creditAdded)} add kele ahet. Ekun baki ${formatINR(persistedBalance)} ahe.`
          : `${formatINR(res.transaction.creditAdded)} has been added to ${res.transaction.customerName}'s khata. ${res.transaction.customerName}'s total outstanding balance is ${formatINR(persistedBalance)}.`
        : lang === 'kn'
        ? `${formatINR(res.transaction.totalAmount)} ಮಾರಾಟ ಸೇವ್ ಆಗಿದೆ (${formatINR(res.transaction.amountPaid)} ಪಾವತಿ). ${res.transaction.customerName} ಅವರ ಒಟ್ಟು ಬಾಕಿ ${formatINR(persistedBalance)} ಆಗಿದೆ.`
        : lang === 'mr'
        ? `${formatINR(res.transaction.totalAmount)} विक्री सेव्ह झाली (${formatINR(res.transaction.amountPaid)} जमा). ${res.transaction.customerName} यांची एकूण बाकी ${formatINR(persistedBalance)} आहे.`
        : lang === 'kanglish'
        ? `${formatINR(res.transaction.totalAmount)} sale save aaytu (${formatINR(res.transaction.amountPaid)} paid). ${res.transaction.customerName} avara total outstanding balance ${formatINR(persistedBalance)} ide.`
        : lang === 'minglish'
        ? `${formatINR(res.transaction.totalAmount)} vikri save zali (${formatINR(res.transaction.amountPaid)} paid). ${res.transaction.customerName}-chi ekun baki ${formatINR(persistedBalance)} ahe.`
        : `Sale of ${formatINR(res.transaction.totalAmount)} has been saved (${formatINR(res.transaction.amountPaid)} paid). ${res.transaction.customerName}'s total outstanding balance is ${formatINR(persistedBalance)}.`;

      appendMessage({
        role: 'assistant',
        text: reply,
        relatedCustomerId: res.transaction.customerId,
        status: 'saved',
      });
      await speakResponse(reply, lang);
      resumeListeningIfContinuous();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save transaction.';
      appendMessage({
        role: 'assistant',
        text: `Could not save the transaction (${msg}). No balance was updated — you can safely retry confirming without creating duplicates.`,
        status: 'error',
      });
    } finally {
      savingDraftLockRef.current = null;
      setSavingDraftId(null);
      setVoiceStage('idle');
    }
  };

  const confirmDraft = async (draftToSave: TransactionDraft) => {
    if (!autoSaveEnabledRef.current) {
      autoSaveEnabledRef.current = true;
      setAutoSaveEnabled(true);
      appendMessage({
        role: 'assistant',
        text: autoSaveNotice(draftToSave.language),
        status: 'info',
      });
    }
    await commitDraft(draftToSave);
  };

  const handleCancelDraft = () => {
    const lang = activeDraftRef.current?.language;
    setActiveDraft(null);
    setEditingDraftId(null);
    setVoiceStage('idle');
    appendMessage({
      role: 'assistant',
      text:
        lang === 'kn'
          ? 'ರದ್ದು ಮಾಡಲಾಗಿದೆ. ಈ ವಹಿವಾಟನ್ನು ಸೇವ್ ಮಾಡಿಲ್ಲ.'
          : lang === 'mr'
          ? 'रद्द केले आहे. हा व्यवहार सेव्ह केलेला नाही.'
          : lang === 'kanglish'
          ? 'Cancel madidini. Ee entry save aagilla.'
          : lang === 'minglish'
          ? 'Cancel kele ahe. Hi entry save zali nahi.'
          : 'Cancelled. The pending entry was not saved.',
      status: 'cancelled',
    });
  };

  const handleUserInstruction = async (rawText: string, overrideLang?: LangMode) => {
    const clean = rawText.trim();
    if (!clean || savingDraftLockRef.current !== null) return;

    // Abort any older in-flight NLU request so rapid/concurrent voice turns never mix!
    if (interpretAbortRef.current) {
      interpretAbortRef.current.abort();
    }
    const reqId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = reqId;
    const abortController = new AbortController();
    interpretAbortRef.current = abortController;

    const currentStore = storeRef.current;
    const currentDraft = activeDraftRef.current;
    const langPref = overrideLang || speechLangRef.current;

    setInputText('');
    setInterimTranscript('');
    setMicError(null);
    appendMessage({ role: 'shopkeeper', text: clean });
    setIsProcessing(true);
    setVoiceStage('understanding');

    try {
      const recentHistory = messagesRef.current.slice(-8).map((m) => ({
        role: (m.role === 'shopkeeper' ? 'shopkeeper' : 'assistant') as 'shopkeeper' | 'assistant',
        text: m.text,
      }));

      const { parsed, parserMode, notice } = await interpretUtterance(
        clean,
        currentStore,
        currentDraft,
        {
          preferredLang: langPref,
          signal: abortController.signal,
          conversationHistory: recentHistory,
          activeCustomerName: activeCustomerContextRef.current?.name || null,
        }
      );

      // Ignore any stale response if a newer instruction has started since
      if (reqId !== latestRequestIdRef.current) {
        return;
      }

      setParserBadge(
        (parserMode === 'gemini-4-hydrogen' || parserMode === 'sarvam-105b-conversations')
          ? (parserMode === 'sarvam-105b-conversations' ? 'Sarvam 105B + Deterministic Ledger' : 'Gemini + Deterministic Ledger')
          : 'Built-in Multilingual Fallback + Ledger'
      );
      if (notice) {
        setMicError(notice);
      }

      const step = processParsedUtterance(parsed, clean, currentStore, currentDraft);

      if (step.action?.type === 'commit_draft') {
        await confirmDraft(step.action.draft);
        return;
      }


      if (step.action?.type === 'cancel_draft') {
        setActiveDraft(null);
        setEditingDraftId(null);
      } else {
        setActiveDraft(step.draft);
        if (step.draft?.customerName && !step.draft.isWalkIn) {
          activeCustomerContextRef.current = {
            id: step.draft.customerId,
            name: step.draft.customerName,
          };
        } else if (step.relatedCustomerId) {
          const matchedCust = currentStore.customers.find((c) => c.id === step.relatedCustomerId);
          if (matchedCust) {
            activeCustomerContextRef.current = { id: matchedCust.id, name: matchedCust.name };
          }
        }
      }

      if (step.draft && shouldAutomaticallyCommitDraft(step.draft, autoSaveEnabledRef.current)) {
        await commitDraft(step.draft);
        return;
      }

      appendMessage({
        role: 'assistant',
        text: step.replyText,
        kannadaText: step.kannadaReplyText,
        draftSnapshot: step.draft && step.draft.stage === 'ready_to_confirm' ? step.draft : undefined,
        disambiguationOptions: step.disambiguationOptions,
        quickReplies: step.quickReplies,
        relatedCustomerId: step.relatedCustomerId,
        status: step.status,
      });

      const spokenText =
        parsed.language === 'kn' && step.kannadaReplyText ? step.kannadaReplyText : step.replyText;

      setIsProcessing(false);
      await speakResponse(spokenText, parsed.language);
      if (reqId === latestRequestIdRef.current) {
        resumeListeningIfContinuous();
      }
    } catch (err) {
      if (isAbortError(err) || reqId !== latestRequestIdRef.current) {
        return;
      }
      setMicError(err instanceof Error ? err.message : 'Failed to process instruction.');
      setVoiceStage('idle');
    } finally {
      if (reqId === latestRequestIdRef.current) {
        interpretAbortRef.current = null;
        setIsProcessing(false);
        if (!isSpeaking) {
          setVoiceStage(
            activeDraftRef.current?.stage === 'ready_to_confirm' ? 'waiting_confirmation' : 'idle'
          );
        }
      }
    }
  };

  const handleSelectDisambiguatedCustomer = (customer: Customer) => {
    if (activeDraft && activeDraft.stage === 'needs_customer_disambiguation') {
      const updatedDraft: TransactionDraft = {
        ...activeDraft,
        customerId: customer.id,
        customerName: customer.name,
        customerQuery: customer.name,
        previousBalance: customer.balance,
        matchingCustomers: undefined,
      };
      const step = processParsedUtterance(
        {
          intent: 'provide_followup',
          language: activeDraft.language,
          customerName: customer.name,
        },
        customer.name,
        store,
        updatedDraft
      );
      setActiveDraft(step.draft);
      setVoiceStage(
        step.draft?.stage === 'ready_to_confirm' ? 'waiting_confirmation' : 'idle'
      );
      appendMessage({ role: 'shopkeeper', text: customer.name });
      if (step.draft && shouldAutomaticallyCommitDraft(step.draft, autoSaveEnabledRef.current)) {
        void commitDraft(step.draft);
        return;
      }
      appendMessage({
        role: 'assistant',
        text: step.replyText,
        kannadaText: step.kannadaReplyText,
        draftSnapshot: step.draft && step.draft.stage === 'ready_to_confirm' ? step.draft : undefined,
        quickReplies: step.quickReplies,
        status: step.status,
      });
    } else {
      appendMessage({ role: 'shopkeeper', text: customer.name });
      appendMessage({
        role: 'assistant',
        text: `${customer.name}'s current khata balance is ${formatINR(customer.balance)}.`,
        relatedCustomerId: customer.id,
        status: 'info',
      });
    }
  };

  const startEditingDraft = (draft: TransactionDraft) => {
    setEditingDraftId(draft.draftId);
    setEditCustomerName(draft.customerName || '');
    setEditTotalAmount(String(draft.totalAmount ?? ''));
    setEditAmountPaid(String(draft.amountPaid ?? 0));
    setEditPaymentMode(draft.paymentMode);
    setEditExpenseTitle(draft.expenseTitle || '');
    setEditExpenseCategory(draft.expenseCategory || 'Other');
  };

  const editExpenseAmountOrFallback = () => {
    const val = parseFloat(editTotalAmount);
    return Number.isFinite(val) ? val : activeDraft?.expenseAmount || 0;
  };

  const applyDraftEdits = () => {
    if (!activeDraft) return;
    if (activeDraft.kind === 'expense') {
      const amt = Math.max(0, Number(editExpenseAmountOrFallback()));
      if (!amt) return;
      const updated: TransactionDraft = {
        ...activeDraft,
        expenseTitle: editExpenseTitle.trim() || activeDraft.expenseTitle,
        expenseCategory: editExpenseCategory,
        expenseAmount: amt,
        paymentMode: editPaymentMode === 'upi' ? 'upi' : 'cash',
        stage: 'ready_to_confirm',
      };
      setActiveDraft(updated);
      setEditingDraftId(null);
      if (autoSaveEnabledRef.current) {
        void commitDraft(updated);
        return;
      }
      appendMessage({
        role: 'assistant',
        text: `Updated expense: ${updated.expenseTitle} (${updated.expenseCategory}) for ${formatINR(amt)}. Ready to save.`,
        draftSnapshot: updated,
        status: 'pending',
      });
      return;
    }

    if (activeDraft.kind === 'payment') {
      const paid = Math.max(0, Number(editAmountPaid) || 0);
      const calc = calculatePaymentCollectionFigures({
        amountReceived: paid,
        previousBalance: activeDraft.previousBalance,
        paymentMode: editPaymentMode === 'upi' ? 'upi' : 'cash',
      });
      const updated: TransactionDraft = {
        ...activeDraft,
        customerName: editCustomerName.trim() || activeDraft.customerName,
        amountPaid: calc.amountPaid,
        creditAdded: calc.creditDelta,
        newBalance: calc.newBalance,
        paymentMode: calc.paymentMode,
        stage: 'ready_to_confirm',
      };
      setActiveDraft(updated);
      setEditingDraftId(null);
      if (autoSaveEnabledRef.current) {
        void commitDraft(updated);
        return;
      }
      appendMessage({
        role: 'assistant',
        text: `Updated payment: ${updated.customerName} paid ${formatINR(calc.amountPaid)}. New balance: ${formatINR(calc.newBalance)}.`,
        draftSnapshot: updated,
        status: 'pending',
      });
      return;
    }

    const total = Math.max(0, Number(editTotalAmount) || 0);
    const paid = Math.max(0, Math.min(total, Number(editAmountPaid) || 0));
    const matchedCust = store.customers.find(
      (c) => c.name.toLowerCase() === editCustomerName.trim().toLowerCase()
    );
    const prevBal = matchedCust ? matchedCust.balance : 0;
    const calc = calculateSaleFigures({
      explicitTotal: total,
      amountReceived: paid,
      previousBalance: prevBal,
    });
    const updated: TransactionDraft = {
      ...activeDraft,
      customerId: matchedCust?.id,
      customerName: matchedCust?.name || editCustomerName.trim() || 'Walk-in Customer',
      isWalkIn: !matchedCust && !editCustomerName.trim(),
      previousBalance: prevBal,
      items: total !== activeDraft.totalAmount ? undefined : activeDraft.items,
      unitPrice: total !== activeDraft.totalAmount ? undefined : activeDraft.unitPrice,
      explicitTotal: calc.totalAmount,
      totalAmount: calc.totalAmount,
      amountPaid: calc.amountPaid,
      creditAdded: calc.pendingAmount,
      newBalance: calc.newBalance,
      paymentMode: editPaymentMode === 'upi' && calc.pendingAmount === 0 ? 'upi' : calc.paymentMode,
      stage: 'ready_to_confirm',
    };
    setActiveDraft(updated);
    setEditingDraftId(null);
    if (autoSaveEnabledRef.current) {
      void commitDraft(updated);
      return;
    }
    appendMessage({
      role: 'assistant',
      text: `Updated summary: Total ${formatINR(calc.totalAmount)}, Paid ${formatINR(
        calc.amountPaid
      )}, Khata ${formatINR(calc.pendingAmount)} for ${updated.customerName}.`,
      draftSnapshot: updated,
      status: 'pending',
    });
  };

  const cleanupAudioMeter = () => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setMicLevel(0);
  };

  const releaseMicResources = () => {
    cleanupAudioMeter();
    if (recordingLimitTimerRef.current !== null) {
      window.clearTimeout(recordingLimitTimerRef.current);
      recordingLimitTimerRef.current = null;
    }
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
    }
    micSessionLockRef.current = false;
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    } else {
      releaseMicResources();
    }
    setIsListening(false);
  };

  const startGeminiAudioRecording = async () => {
    if (micSessionLockRef.current || isListening || isProcessing) return;
    micSessionLockRef.current = true;
    setMicError(null);
    setInterimTranscript('');
    latestTranscriptRef.current = '';
    audioChunksRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      micSessionLockRef.current = false;
      continuousActiveRef.current = false;
      setContinuousActive(false);
      setMicError('Microphone audio recording is not supported in this browser. Please type your instruction below.');
      inputRef.current?.focus();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeStreamRef.current = stream;

      let peakLevel = 0;
      let hadSpeech = false;
      let meterActive = false;
      let lastSpeechAt = Date.now();
      let silenceTriggeredStop = false;

      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioContextRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          meterActive = true;
          const data = new Uint8Array(analyser.frequencyBinCount);
          const updateMeter = () => {
            analyser.getByteTimeDomainData(data);
            let maxDeviation = 0;
            for (let i = 0; i < data.length; i++) {
              const dev = Math.abs(data[i] - 128) / 128;
              if (dev > maxDeviation) maxDeviation = dev;
            }
            if (maxDeviation > peakLevel) peakLevel = maxDeviation;
            if (maxDeviation > 0.045) {
              hadSpeech = true;
              lastSpeechAt = Date.now();
            }
            setMicLevel(Math.min(100, Math.round(maxDeviation * 260)));

            // In Continuous mode, auto-stop after 1.8s of silence following detected speech
            if (
              interactionModeRef.current === 'continuous' &&
              continuousActiveRef.current &&
              hadSpeech &&
              !silenceTriggeredStop &&
              Date.now() - lastSpeechAt > 1800 &&
              mediaRecorderRef.current?.state === 'recording'
            ) {
              silenceTriggeredStop = true;
              mediaRecorderRef.current.stop();
              return;
            }

            meterRafRef.current = requestAnimationFrame(updateMeter);
          };
          meterRafRef.current = requestAnimationFrame(updateMeter);
        }
      } catch {
        // AudioContext optional
      }

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenType = preferredTypes.find(
        (t) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(t)
      );
      const recorder = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        releaseMicResources();
        mediaRecorderRef.current = null;
        setIsListening(false);
        const rawType = recorder.mimeType || chosenType || 'audio/webm';
        const cleanMime = rawType.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: cleanMime });
        audioChunksRef.current = [];

        if (blob.size < 150) {
          setMicError('Audio recording was empty or too short. Please tap Speak, talk clearly, then stop.');
          setVoiceStage('idle');
          return;
        }

        if (meterActive && !hadSpeech && peakLevel < 0.015) {
          consecutiveSilenceRef.current += 1;
          if (continuousActiveRef.current && consecutiveSilenceRef.current >= 2) {
            continuousActiveRef.current = false;
            setContinuousActive(false);
          }
          setVoiceStage('idle');
          setMicError('No speech detected in microphone audio. Speak closer to the mic or type below.');
          return;
        }

        // Prevent duplicate transcription of exact same audio buffer
        const audioSig = `${blob.size}:${blob.type}`;
        if (lastAudioSignatureRef.current === audioSig && blob.size < 2048) {
          setVoiceStage('idle');
          return;
        }
        lastAudioSignatureRef.current = audioSig;

        setIsProcessing(true);
        setVoiceStage('transcribing');
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = String(reader.result || '');
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });

          const currentLang = speechLangRef.current;
          const transcription = await transcribeAudioWithServer(base64, cleanMime, 'auto-detect');
          const transcript = transcription.transcript;
          setIsProcessing(false);

          if (!transcript) {
            consecutiveSilenceRef.current += 1;
            if (continuousActiveRef.current && consecutiveSilenceRef.current >= 2) {
              continuousActiveRef.current = false;
              setContinuousActive(false);
            }
            setVoiceStage('idle');
            setMicError(
              peakLevel < 0.02
                ? 'Microphone input was silent (continuous loop paused). Tap Speak when ready or type below.'
                : 'Speech was unclear. Please repeat or type below.'
            );
            return;
          }

          consecutiveSilenceRef.current = 0;
          setMicError(null);
          const detectedLanguage = transcription.languageCode?.startsWith('kn')
            ? 'kn'
            : transcription.languageCode?.startsWith('mr')
            ? 'mr'
            : transcription.languageCode?.startsWith('en')
            ? 'en'
            : detectUtteranceLanguage(transcript, currentLang);
          if (autoSendVoice) {
            void handleUserInstruction(transcript, detectedLanguage);
          } else {
            setInputText(transcript);
            setVoiceStage('idle');
            inputRef.current?.focus();
          }
        } catch (err) {
          setIsProcessing(false);
          setVoiceStage('idle');
          continuousActiveRef.current = false;
          setContinuousActive(false);
          setMicError(
            err instanceof Error ? err.message : 'Audio transcription failed. Please type below.'
          );
        }
      };

      mediaRecorderRef.current = recorder;
      setIsListening(true);
      setVoiceStage('listening');
      recorder.start(250);
      // Saaras REST accepts clips up to 30 seconds; stop a little early to leave upload margin.
      recordingLimitTimerRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          setMicError('Voice clip reached the 26-second limit. The recording is being processed now.');
          mediaRecorderRef.current.stop();
        }
      }, 26000);
    } catch (err) {
      releaseMicResources();
      setIsListening(false);
      setVoiceStage('idle');
      continuousActiveRef.current = false;
      setContinuousActive(false);
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setMicError(
          'Microphone permission was denied. Allow microphone access in your browser address bar, or type your instruction below.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setMicError('No microphone device was found on this system. Please use the text input below.');
      } else {
        setMicError(
          'Could not access the microphone. Check browser permissions or use the text input below.'
        );
      }
      inputRef.current?.focus();
    }
  };

  const startBrowserSpeechRecognition = async () => {
    if (micSessionLockRef.current || isListening || isProcessing) return;
    micSessionLockRef.current = true;
    setMicError(null);
    setInterimTranscript('');
    latestTranscriptRef.current = '';

    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      micSessionLockRef.current = false;
      if (geminiConfiguredRef.current) {
        setCaptureMode('gemini');
        void startGeminiAudioRecording();
        return;
      }
      continuousActiveRef.current = false;
      setContinuousActive(false);
      setMicError(
        'Browser Speech Recognition is not supported here (Chrome/Edge work best). Please type your instruction below.'
      );
      inputRef.current?.focus();
      return;
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const probeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        probeStream.getTracks().forEach((t) => t.stop());
      } catch {
        micSessionLockRef.current = false;
        continuousActiveRef.current = false;
        setContinuousActive(false);
        setMicError(
          'Microphone permission was denied. Allow microphone access in browser settings or type below.'
        );
        inputRef.current?.focus();
        return;
      }
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = langToBcp47(speechLangRef.current);
      rec.interimResults = true;
      rec.continuous = interactionModeRef.current === 'push_to_talk';

      let finalTranscript = '';
      latestTranscriptRef.current = '';
      let switchedToFallback = false;

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const t = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += t + ' ';
          } else {
            interim += t;
          }
        }
        const combined = (finalTranscript + ' ' + interim).trim();
        latestTranscriptRef.current = combined;
        setInterimTranscript(combined);
      };

      rec.onerror = (event) => {
        setIsListening(false);
        recognitionRef.current = null;
        micSessionLockRef.current = false;
        setVoiceStage('idle');

        if (
          (event.error === 'not-allowed' ||
            event.error === 'service-not-allowed' ||
            event.error === 'network' ||
            event.error === 'audio-capture') &&
          geminiConfiguredRef.current
        ) {
          switchedToFallback = true;
          setCaptureMode('gemini');
          void startGeminiAudioRecording();
          return;
        }
        if (event.error === 'no-speech') {
          consecutiveSilenceRef.current += 1;
          if (continuousActiveRef.current && consecutiveSilenceRef.current < 2) {
            resumeListeningIfContinuous();
            return;
          }
          continuousActiveRef.current = false;
          setContinuousActive(false);
          setMicError("I didn't hear any speech (listening paused). Tap Speak when ready or type below.");
        } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          continuousActiveRef.current = false;
          setContinuousActive(false);
          setMicError(
            'Browser speech service is blocked in this frame. Please type your instruction below or switch to AI Auto-Detect Audio.'
          );
        } else {
          continuousActiveRef.current = false;
          setContinuousActive(false);
          setMicError(`Speech recognition error (${event.error}). You can type your instruction below.`);
        }
        inputRef.current?.focus();
      };

      rec.onend = () => {
        if (switchedToFallback) return;
        setIsListening(false);
        recognitionRef.current = null;
        micSessionLockRef.current = false;
        const clean = (finalTranscript || latestTranscriptRef.current).trim();
        finalTranscript = '';
        latestTranscriptRef.current = '';
        setInterimTranscript('');

        if (clean) {
          consecutiveSilenceRef.current = 0;
          if (autoSendVoice) {
            void handleUserInstruction(clean, speechLangRef.current);
          } else {
            setInputText(clean);
            setVoiceStage('idle');
            inputRef.current?.focus();
          }
        } else {
          setVoiceStage('idle');
        }
      };

      recognitionRef.current = rec;
      setIsListening(true);
      setVoiceStage('listening');
      rec.start();
    } catch {
      setIsListening(false);
      micSessionLockRef.current = false;
      setVoiceStage('idle');
      if (geminiConfiguredRef.current) {
        setCaptureMode('gemini');
        void startGeminiAudioRecording();
        return;
      }
      continuousActiveRef.current = false;
      setContinuousActive(false);
      setMicError('Could not start microphone. Please check browser permissions or type below.');
      inputRef.current?.focus();
    }
  };

  const toggleMic = () => {
    if (isListening) {
      if (interactionMode === 'continuous') {
        continuousActiveRef.current = false;
        setContinuousActive(false);
      }
      stopListening();
      return;
    }

    if (!isProcessing && !micSessionLockRef.current) {
      stopSpeaking();
      consecutiveSilenceRef.current = 0;
      if (interactionMode === 'continuous') {
        continuousActiveRef.current = true;
        setContinuousActive(true);
      } else {
        continuousActiveRef.current = false;
        setContinuousActive(false);
      }

      if (captureMode === 'gemini' && geminiConfigured) {
        void startGeminiAudioRecording();
      } else {
        void startBrowserSpeechRecognition();
      }
    }
  };

  const todaySummary = computeReportsSummary(
    store.transactions,
    store.customers,
    store.expenses,
    store.products,
    'daily'
  );

  const stageLabel =
    voiceStage === 'listening'
      ? `Listening (${langToDisplayLabel(speechLang)})`
      : voiceStage === 'transcribing'
      ? 'Transcribing voice...'
      : voiceStage === 'understanding'
      ? 'Understanding...'
      : voiceStage === 'speaking'
      ? 'Speaking reply...'
      : voiceStage === 'saving'
      ? 'Saving to ledger...'
      : voiceStage === 'waiting_confirmation' || activeDraft?.stage === 'ready_to_confirm'
      ? 'Waiting for Confirmation'
      : 'Ready';

  return (
    <div className="flex flex-col gap-6">
      {/* Today Snapshot Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Today's Sales</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {formatINR(todaySummary.totalSales)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {todaySummary.salesCount} sale{todaySummary.salesCount === 1 ? '' : 's'} recorded
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Payments Received Today</div>
          <div className="mt-1 text-2xl font-semibold text-emerald-700 font-mono-num">
            {formatINR(todaySummary.totalPaymentsReceived)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Sale cash {formatINR(todaySummary.paymentsAtSale)} · Khata {formatINR(todaySummary.khataCollections)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Pending Credit Overall</div>
          <div className="mt-1 text-2xl font-semibold text-amber-700 font-mono-num">
            {formatINR(todaySummary.outstandingBalances)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Across {store.customers.filter((c) => c.balance > 0).length} customers
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Today's Expenses</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono-num">
            {formatINR(todaySummary.totalExpenses)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {todaySummary.expenseCount} expense{todaySummary.expenseCount === 1 ? '' : 's'} logged
          </div>
        </div>
      </div>

      {/* Full-Width Conversation Workspace with Sticky Bottom Mic & Input Bar */}
      <div className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[540px] lg:h-[calc(100vh-260px)]">
        {/* Compact Voice & Language Controls Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Assistant Conversation</h2>
                <p className="text-xs text-slate-500">{parserBadge}</p>
                {autoSaveEnabled && (
                  <p className="text-[11px] font-medium text-emerald-700">
                    Auto-save on for this conversation
                  </p>
                )}
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                  voiceStage === 'listening'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : voiceStage === 'transcribing' ||
                      voiceStage === 'understanding' ||
                      voiceStage === 'saving'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : voiceStage === 'speaking'
                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                    : voiceStage === 'waiting_confirmation'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {stageLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Optional fallback language; AI speech transcription detects each utterance automatically. */}
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-500">
                  {captureMode === 'gemini' && geminiConfigured
                    ? 'AI audio auto-detects each recording'
                    : 'Browser speech uses selected language'}
                </span>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'kn', label: 'ಕನ್ನಡ' },
                    { id: 'mr', label: 'मराठी' },
                    { id: 'kanglish', label: 'kn+en' },
                    { id: 'minglish', label: 'mr+en' },
                    { id: 'en', label: 'English' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSpeechLang(item.id)}
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      speechLang === item.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                </div>
              </div>

              {/* Interaction Mode: Push-to-Talk vs Continuous */}
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    continuousActiveRef.current = false;
                    setContinuousActive(false);
                    setInteractionMode('push_to_talk');
                  }}
                  className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    interactionMode === 'push_to_talk'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Push-to-Talk
                </button>
                <button
                  type="button"
                  onClick={() => setInteractionMode('continuous')}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    interactionMode === 'continuous'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Radio className="w-3 h-3 text-emerald-700" />
                  <span>Continuous</span>
                </button>
              </div>

              {geminiConfigured && (
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setUserPickedCaptureMode(true);
                      setCaptureMode('gemini');
                    }}
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      captureMode === 'gemini'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    AI Auto-Detect Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserPickedCaptureMode(true);
                      setCaptureMode('browser');
                    }}
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      captureMode === 'browser'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Live Speech
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setAutoSendVoice((v) => !v)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                title="Choose whether spoken speech sends automatically or stays in input box for review"
              >
                {autoSendVoice ? 'Auto-Send Speech' : 'Review Speech First'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !voiceReplyEnabled;
                  setVoiceReplyEnabled(next);
                  if (!next) stopSpeaking();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                title="Toggle spoken assistant responses"
              >
                {voiceReplyEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>{voiceReplyEnabled ? 'Voice Reply On' : 'Muted'}</span>
              </button>

              {(continuousActive || isSpeaking || isListening) && (
                <button
                  type="button"
                  onClick={stopAllVoiceActivity}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop Voice</span>
                </button>
              )}

              {activeDraft && (
                <button
                  type="button"
                  onClick={handleCancelDraft}
                  className="text-xs font-medium text-slate-600 hover:text-red-700 inline-flex items-center gap-1 px-2 py-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear Pending</span>
                </button>
              )}
            </div>
          </div>

          {/* Quick Try Sample Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-[11px] font-medium text-slate-400 shrink-0 mr-1">Try:</span>
            {SAMPLE_PROMPTS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => {
                  setSpeechLang(sample.lang);
                  void handleUserInstruction(sample.text, sample.lang);
                }}
                disabled={isProcessing}
                className="text-xs px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {sample.label}
              </button>
            ))}
          </div>

          {/* Honest Browser Speech / TTS Language Capability Notice */}
          {(!speechApiSupported && captureMode === 'browser') && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
              Browser Web Speech API is unavailable here. Use the text box below{geminiConfigured ? ' or AI Auto-Detect Audio' : ''}.
            </p>
          )}
          {voiceReplyEnabled &&
            !geminiConfigured &&
            (speechLang === 'kn' || speechLang === 'mr') &&
            browserTtsVoices.length > 0 &&
            !hasNativeTtsVoice && (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                Native browser {speechLang === 'kn' ? 'Kannada' : 'Marathi'} TTS voice is not installed on this OS/browser; replies display in {speechLang === 'kn' ? 'Kannada' : 'Marathi'} text with fallback audio.
              </p>
            )}
        </div>

        {/* Scrollable Messages Thread */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.map((msg, msgIdx) => {
            const isShopkeeper = msg.role === 'shopkeeper';
            const isLatestMessage = msgIdx === messages.length - 1;
            const isLatestShopkeeper =
              isShopkeeper &&
              !messages.slice(msgIdx + 1).some((m) => m.role === 'shopkeeper');
            const isActiveCard =
              msg.draftSnapshot &&
              activeDraft &&
              msg.draftSnapshot.draftId === activeDraft.draftId &&
              activeDraft.stage === 'ready_to_confirm';

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isShopkeeper ? 'items-end' : 'items-start'}`}
              >
                <div className="text-[11px] text-slate-400 mb-1 px-1 flex items-center gap-2">
                  <span>
                    {isShopkeeper ? 'Shopkeeper' : 'HisabFlow'} ·{' '}
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {isLatestShopkeeper && (
                    <button
                      type="button"
                      onClick={() => {
                        setInputText(msg.text);
                        inputRef.current?.focus();
                      }}
                      className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer"
                      title="Edit this transcript in the input box and re-send"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
                <div
                  className={`max-w-[90%] sm:max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    isShopkeeper
                      ? 'bg-emerald-700 text-white'
                      : msg.status === 'error'
                      ? 'bg-red-50 border border-red-200 text-red-900'
                      : msg.status === 'saved'
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-950'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.text}</p>
                  {msg.kannadaText && (
                    <p
                      className={`mt-1.5 text-xs ${
                        isShopkeeper ? 'text-emerald-100' : 'text-slate-600'
                      }`}
                    >
                      {msg.kannadaText}
                    </p>
                  )}

                  {msg.relatedCustomerId && (
                    <button
                      type="button"
                      onClick={() => onOpenCustomerKhata(msg.relatedCustomerId!)}
                      className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-emerald-950 underline underline-offset-2 cursor-pointer"
                    >
                      <span>View Customer Khata</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {isLatestMessage && msg.disambiguationOptions && msg.disambiguationOptions.length > 0 && (
                    <div className="mt-3 flex flex-col gap-2">
                      {msg.disambiguationOptions.map((cust) => (
                        <button
                          key={cust.id}
                          type="button"
                          onClick={() => handleSelectDisambiguatedCustomer(cust)}
                          className="flex items-center justify-between gap-3 w-full text-left px-3 py-2 rounded-lg bg-white border border-slate-200 hover:border-emerald-600 text-slate-900 text-xs font-medium transition-colors cursor-pointer"
                        >
                          <span>
                            {cust.name}
                            {cust.phone ? ` · ${cust.phone}` : ''}
                          </span>
                          <span className="font-mono-num text-amber-700">
                            Bal: {formatINR(cust.balance)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {isLatestMessage && msg.quickReplies && msg.quickReplies.length > 0 && activeDraft && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {msg.quickReplies.map((qr) => (
                        <button
                          key={qr.label}
                          type="button"
                          onClick={() => void handleUserInstruction(qr.value)}
                          disabled={isProcessing || savingDraftId !== null}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-emerald-700 text-xs font-semibold text-slate-800 transition-colors cursor-pointer"
                        >
                          {qr.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Interactive Confirmation Card */}
                {isActiveCard && activeDraft && (
                  <div className="mt-3 w-full max-w-[92%] sm:max-w-[85%] bg-white border border-slate-300 rounded-xl p-4 shadow-xs">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                      <span className="text-xs font-semibold text-slate-700">
                        {activeDraft.kind === 'customer'
                          ? 'Confirm New Customer Account'
                          : activeDraft.kind === 'expense'
                          ? 'Confirm Expense Entry'
                          : activeDraft.kind === 'payment'
                          ? 'Confirm Khata Payment'
                          : 'Confirm Sale & Khata Summary'}
                      </span>
                      {activeDraft.kind !== 'customer' && <button
                        type="button"
                        onClick={() =>
                          editingDraftId === activeDraft.draftId
                            ? setEditingDraftId(null)
                            : startEditingDraft(activeDraft)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>
                          {editingDraftId === activeDraft.draftId ? 'Close Edit' : 'Edit Details'}
                        </span>
                      </button>}
                    </div>

                    {editingDraftId === activeDraft.draftId ? (
                      <div className="mt-3 space-y-3 text-xs">
                        {activeDraft.kind === 'expense' ? (
                          <>
                            <div>
                              <label className="block text-slate-600 mb-1">Description</label>
                              <input
                                type="text"
                                value={editExpenseTitle}
                                onChange={(e) => setEditExpenseTitle(e.target.value)}
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-slate-600 mb-1">Category</label>
                                <select
                                  value={editExpenseCategory}
                                  onChange={(e) =>
                                    setEditExpenseCategory(e.target.value as ExpenseCategory)
                                  }
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                                >
                                  <option value="Rent">Rent</option>
                                  <option value="Electricity">Electricity</option>
                                  <option value="Transport">Transport</option>
                                  <option value="Staff">Staff</option>
                                  <option value="Supplies">Supplies</option>
                                  <option value="Other">Other</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-slate-600 mb-1">Amount (₹)</label>
                                <input
                                  type="number"
                                  min="1"
                                  value={editTotalAmount || activeDraft.expenseAmount || ''}
                                  onChange={(e) => setEditTotalAmount(e.target.value)}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num"
                                />
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-slate-600 mb-1">Customer</label>
                                <input
                                  type="text"
                                  value={editCustomerName}
                                  onChange={(e) => setEditCustomerName(e.target.value)}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                                />
                              </div>
                              {activeDraft.kind === 'sale' && (
                                <div>
                                  <label className="block text-slate-600 mb-1">Total Amount (₹)</label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={editTotalAmount}
                                    onChange={(e) => setEditTotalAmount(e.target.value)}
                                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num"
                                  />
                                </div>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-slate-600 mb-1">Amount Paid (₹)</label>
                                <input
                                  type="number"
                                  min="0"
                                  value={editAmountPaid}
                                  onChange={(e) => setEditAmountPaid(e.target.value)}
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-num"
                                />
                              </div>
                              <div>
                                <label className="block text-slate-600 mb-1">Mode</label>
                                <select
                                  value={editPaymentMode}
                                  onChange={(e) =>
                                    setEditPaymentMode(e.target.value as PaymentMode)
                                  }
                                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                                >
                                  <option value="cash">Cash</option>
                                  <option value="upi">UPI</option>
                                  <option value="credit">Credit / Khata</option>
                                </select>
                              </div>
                            </div>
                          </>
                        )}
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={applyDraftEdits}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-medium cursor-pointer"
                          >
                            Apply Changes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 space-y-2 text-xs">
                        {activeDraft.kind === 'customer' ? (
                          <>
                            <div className="flex justify-between"><span className="text-slate-500">Customer name</span><span className="font-semibold text-slate-900">{activeDraft.customerName}</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Mobile number</span><span className="font-medium text-slate-900">{activeDraft.customerPhone || 'Not provided'}</span></div>
                            <div className="flex justify-between pt-1.5 border-t border-slate-100 text-sm font-semibold"><span className="text-slate-700">Opening khata balance</span><span className="font-mono-num text-amber-700">{formatINR(activeDraft.openingBalance || 0)}</span></div>
                            <p className="text-[11px] text-slate-500">No account will be created until you confirm below.</p>
                          </>
                        ) : activeDraft.kind === 'expense' ? (
                          <>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Description</span>
                              <span className="font-medium text-slate-900">
                                {activeDraft.expenseTitle}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Category</span>
                              <span className="font-medium text-slate-900">
                                {activeDraft.expenseCategory}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Payment Method</span>
                              <span className="font-medium text-slate-900">
                                {formatPaymentMethodLabel(activeDraft.paymentMode)}
                              </span>
                            </div>
                            <div className="flex justify-between pt-1.5 border-t border-slate-100 text-sm font-semibold">
                              <span className="text-slate-700">Expense Amount</span>
                              <span className="font-mono-num text-slate-900">
                                {formatINR(activeDraft.expenseAmount || 0)}
                              </span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Customer</span>
                              <span className="font-semibold text-slate-900">
                                {activeDraft.customerName}
                                {!activeDraft.customerId && !activeDraft.isWalkIn
                                  ? ' (New Customer)'
                                  : ''}
                              </span>
                            </div>
                            {activeDraft.items && activeDraft.items.length > 1 ? (
                              <div className="pt-1.5 border-t border-slate-100 space-y-1">
                                <div className="text-slate-500">Items ({activeDraft.items.length})</div>
                                {activeDraft.items.map((it, idx) => (
                                  <div
                                    key={`${it.productName}-${idx}`}
                                    className="flex justify-between text-slate-900"
                                  >
                                    <span>
                                      {it.productName}
                                      {it.quantity ? ` (${it.quantity} ${it.unit || ''})` : ''}
                                      {it.unitPrice ? ` × ${formatINR(it.unitPrice)}` : ''}
                                    </span>
                                    <span className="font-mono-num font-medium">
                                      {formatINR(it.totalPrice || 0)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              activeDraft.productName && (
                                <div className="flex justify-between">
                                  <span className="text-slate-500">Item</span>
                                  <span className="font-medium text-slate-900">
                                    {activeDraft.quantity
                                      ? `${activeDraft.quantity} ${
                                          activeDraft.unit === 'pkt'
                                            ? activeDraft.quantity === 1
                                              ? 'packet'
                                              : 'packets'
                                            : activeDraft.unit || ''
                                        } ${activeDraft.productName}${
                                          activeDraft.unitPrice
                                            ? ` (${formatINR(activeDraft.unitPrice)} each)`
                                            : ''
                                        }`
                                      : activeDraft.productName}
                                  </span>
                                </div>
                              )
                            )}
                            {activeDraft.kind === 'sale' && (
                              <div className="flex justify-between">
                                <span className="text-slate-500">Total Amount</span>
                                <span className="font-mono-num font-semibold text-slate-900">
                                  {formatINR(activeDraft.totalAmount || 0)}
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between">
                              <span className="text-slate-500">Amount Received</span>
                              <span className="font-mono-num font-semibold text-emerald-700">
                                {formatINR(activeDraft.amountPaid || 0)}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Payment Method</span>
                              <span className="font-medium text-slate-900">
                                {formatPaymentMethodLabel(
                                  activeDraft.paymentMode,
                                  activeDraft.creditAdded
                                )}
                              </span>
                            </div>
                            {activeDraft.kind === 'sale' && (
                              <div className="flex justify-between">
                                <span className="text-slate-500">Added to Khata</span>
                                <span
                                  className={`font-mono-num font-semibold ${
                                    (activeDraft.creditAdded || 0) > 0
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  {formatINR(activeDraft.creditAdded || 0)}
                                </span>
                              </div>
                            )}
                            {activeDraft.expectedPaymentNote && (
                              <div className="flex justify-between">
                                <span className="text-slate-500">Expected Payment</span>
                                <span className="font-medium text-slate-900">
                                  {activeDraft.expectedPaymentNote}
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between pt-1.5 border-t border-slate-100">
                              <span className="text-slate-500">Khata Balance</span>
                              <span className="font-mono-num font-semibold text-slate-900">
                                {formatINR(activeDraft.previousBalance)} →{' '}
                                {formatINR(activeDraft.newBalance ?? activeDraft.previousBalance)}
                              </span>
                            </div>
                          </>
                        )}

                        <div className="pt-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void confirmDraft(activeDraft)}
                            disabled={savingDraftId === activeDraft.draftId}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-4 h-4" />
                            <span>
                              {savingDraftId === activeDraft.draftId
                                ? 'Saving...'
                                : 'Confirm & Save'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelDraft}
                            disabled={savingDraftId === activeDraft.draftId}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* Sticky Bottom Voice & Text Composer Bar */}
        <div className="sticky bottom-16 lg:bottom-0 z-20 bg-white border-t border-slate-200 rounded-b-xl">
          {(isListening ||
            isProcessing ||
            isSpeaking ||
            interimTranscript ||
            micError ||
            (activeDraft && activeDraft.stage !== 'ready_to_confirm')) && (
            <div className="px-4 pt-3 space-y-2">
              {activeDraft && activeDraft.stage !== 'ready_to_confirm' && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
                  <span className="truncate">
                    Waiting for details
                    {activeDraft.customerName ? ` (${activeDraft.customerName})` : ''}
                    {activeDraft.productName ? ` — ${activeDraft.productName}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelDraft}
                    className="shrink-0 font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              )}

              {isListening && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  <div className="flex items-center gap-2 font-medium">
                    <Mic className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    <span>
                      {captureMode === 'gemini'
                        ? interactionMode === 'continuous'
                          ? 'Continuous listening... Speak clearly (auto-sends on pause).'
                          : 'Recording audio... Speak now, then tap Stop.'
                        : `Listening (${langToDisplayLabel(speechLang)})...`}
                    </span>
                  </div>
                  {captureMode === 'gemini' && (
                    <div className="flex items-center gap-2 w-28 sm:w-36 shrink-0">
                      <div className="flex-1 h-1.5 bg-red-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-red-600 transition-all duration-75"
                          style={{ width: `${Math.max(6, micLevel)}%` }}
                        />
                      </div>
                      <span className="font-mono-num text-[11px]">{micLevel}%</span>
                    </div>
                  )}
                </div>
              )}

              {interimTranscript && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800">
                  “{interimTranscript}”
                </div>
              )}

              {isProcessing && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                  {voiceStage === 'transcribing'
                    ? 'Transcribing speech...'
                    : 'Understanding your instruction...'}
                </div>
              )}

              {isSpeaking && (
                <div className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-900">
                  <span>Speaking assistant reply...</span>
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="text-sky-800 hover:text-sky-950 font-semibold cursor-pointer"
                  >
                    Mute
                  </button>
                </div>
              )}

              {micError && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span className="flex-1">{micError}</span>
                  <button
                    type="button"
                    onClick={() => setMicError(null)}
                    className="text-amber-700 hover:text-amber-950 cursor-pointer"
                    aria-label="Dismiss notice"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Unified Bottom Microphone + Text Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleUserInstruction(inputText);
            }}
            className="p-3 sm:p-4 flex items-center gap-2.5"
          >
            <button
              type="button"
              onClick={toggleMic}
              disabled={isProcessing}
              aria-label={isListening ? 'Stop recording' : 'Tap to speak'}
              title={isListening ? 'Tap to stop recording' : 'Tap to speak'}
              className={`h-11 px-3.5 sm:px-4 rounded-full inline-flex items-center justify-center gap-1.5 font-semibold text-xs transition-all cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                isListening
                  ? 'bg-red-600 hover:bg-red-700 text-white ring-4 ring-red-100'
                  : 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs'
              } ${isProcessing ? 'opacity-50 cursor-wait' : ''}`}
            >
              {isListening ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
              <span className="whitespace-nowrap">
                {isListening ? 'Stop' : interactionMode === 'continuous' ? 'Start Talk' : 'Speak'}
              </span>
            </button>

            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder='Speak or type in ಕನ್ನಡ, मराठी, kn+en, mr+en, or English...'
              className="flex-1 min-w-0 h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700"
            />

            <button
              type="submit"
              disabled={!inputText.trim() || isProcessing}
              className="h-11 inline-flex items-center gap-1.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
