/**
 * Answers that need no server and no AI model:
 *  1) questions about the latest analysis (exact numbers, English / Kannada / Hindi templates)
 *  2) a few fixed explanations (what is NDVI, how the analysis works) used when the backend is not reachable.
 */
import { answerOrNull } from './AskAnalysis';
import type { StoredAnalysis } from './analysisContext';
import { buildParts, buildFindings } from './summaryText';
import type { Lang } from './summaryText';

// Kannada / Hindi words people may type -> English keywords the answer engine understands
const WORDS: [string[], string][] = [
  [['ಸಾರಾಂಶ', 'सारांश', 'ಸಂಕ್ಷಿಪ್ತ', 'संक्षेप'], 'overall summary'],
  [['ಮಳೆ', 'वर्षा', 'बारिश'], 'how much rain'],
  [['ಅಪಾಯ', 'जोखिम', 'खतरा', 'ಬರ ', 'सूखा'], 'drought risk'],
  [['ಋತು', 'मौसम'], 'is it seasonal'],
  [['ಹಸಿರು', 'हरा', 'हरियाली'], 'ndvi vegetation'],
];

function normalise(text: string): string {
  for (const [ws, en] of WORDS) if (ws.some(w => text.includes(w))) return en;
  return text;
}

const T: Record<string, Record<Lang, string>> = {
  name: {
    en: "I'm the **EcoSense AI Assistant**. I help you understand satellite vegetation analysis: NDVI, land cover, change detection, weather and your latest results.",
    kn: 'ನಾನು **EcoSense AI ಸಹಾಯಕ**. NDVI, ಭೂ ಹೊದಿಕೆ, ಬದಲಾವಣೆ ಪತ್ತೆ, ಹವಾಮಾನ ಮತ್ತು ನಿಮ್ಮ ಇತ್ತೀಚಿನ ವಿಶ್ಲೇಷಣೆಯ ಫಲಿತಾಂಶಗಳನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ನಾನು ನಿಮಗೆ ಸಹಾಯ ಮಾಡುತ್ತೇನೆ.',
    hi: 'मैं **EcoSense AI सहायक** हूँ। मैं NDVI, भूमि आवरण, बदलाव की पहचान, मौसम और आपके नवीनतम विश्लेषण के नतीजे समझने में आपकी मदद करता हूँ।',
  },
  can: {
    en: 'I can:\n\n- Summarise your latest analysis (English, Kannada, Hindi)\n- Tell you how much vegetation was lost or gained\n- Show the biggest change areas and land-cover changes\n- Tell you if the change may just be seasonal\n- Give the rain, temperature and drought / fire-risk indicator\n- Explain NDVI and how this app works\n\nTry: "Overall summary".',
    kn: 'ನಾನು ಇವುಗಳಿಗೆ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ:\n\n- ನಿಮ್ಮ ಇತ್ತೀಚಿನ ವಿಶ್ಲೇಷಣೆಯ ಸಾರಾಂಶ\n- ಎಷ್ಟು ಹಸಿರು ಹೆಚ್ಚಾಗಿದೆ ಅಥವಾ ಕಡಿಮೆಯಾಗಿದೆ\n- ಮಳೆ ಮತ್ತು ಬರ / ಬೆಂಕಿ ಅಪಾಯ\n- ಬದಲಾವಣೆ ಋತುವಿನ ಕಾರಣವೇ ಎಂಬುದು\n\nಪ್ರಯತ್ನಿಸಿ: "ಸಾರಾಂಶ".',
    hi: 'मैं इनमें मदद कर सकता हूँ:\n\n- आपके नवीनतम विश्लेषण का सारांश\n- कितनी हरियाली बढ़ी या घटी\n- वर्षा और सूखा / आग का जोखिम\n- क्या बदलाव सिर्फ मौसम की वजह से है\n\nकोशिश करें: "सारांश".',
  },
  hi: {
    en: "Hello! I'm the EcoSense AI Assistant. Ask me about your latest analysis, or say \"what can you do\".",
    kn: 'ನಮಸ್ಕಾರ! ನಾನು EcoSense AI ಸಹಾಯಕ. ನಿಮ್ಮ ಇತ್ತೀಚಿನ ವಿಶ್ಲೇಷಣೆಯ ಬಗ್ಗೆ ಕೇಳಿ, ಅಥವಾ "ಸಾರಾಂಶ" ಎಂದು ಹೇಳಿ.',
    hi: 'नमस्ते! मैं EcoSense AI सहायक हूँ। अपने नवीनतम विश्लेषण के बारे में पूछिए, या "सारांश" कहिए।',
  },
  thanks: { en: "You're welcome! Ask me anything else about your analysis.", kn: 'ಸ್ವಾಗತ! ವಿಶ್ಲೇಷಣೆಯ ಬಗ್ಗೆ ಇನ್ನೇನಾದರೂ ಕೇಳಿ.', hi: 'आपका स्वागत है! विश्लेषण के बारे में और कुछ पूछिए।' },
};

/** Friendly replies that need no analysis and no server (name, greeting, what can you do, thanks). */
export function smallTalk(text: string, lang: Lang): { text: string; lang: Lang } | null {
  const t = text.trim().toLowerCase();
  const say = (k: keyof typeof T) => ({ text: T[k][lang], lang });
  if (/(your|ur|you'?re? )\s*name|who are you|what are you|what should i call you|introduce yourself|ಹೆಸರ|नाम/.test(t)) return say('name');
  if (/what can you do|what do you do|how can you help|can you help|\bhelp\b|ಏನು ಮಾಡ|क्या कर सकते|मदद|ಸಹಾಯ/.test(t)) return say('can');
  if (/thank|ಧನ್ಯವಾದ|धन्यवाद|शुक्रिया/.test(t)) return say('thanks');
  if (/^(hi|hello|hey|hii+|namaste|namaskara|good (morning|afternoon|evening))\b|^(ನಮಸ್ಕಾರ|नमस्ते)/.test(t)) return say('hi');
  return null;
}

/** "What is NDVI" / "how does the app work" - fixed explanations, checked BEFORE the analysis numbers. */
export function definitionAnswer(text: string): string | null {
  const t = text.toLowerCase();
  if (/what is ndvi|what'?s ndvi|explain ndvi|define ndvi|meaning of ndvi|what does ndvi|ndvi mean/.test(t)) return offlineFaq('what is ndvi');
  if (/how (does|do) (the |this )?(app|analysis|satellite|ecosense|it|system)\b.*(work|analy)|how .*(analysis|app) work|which data|data source|where .*data (come|from)/.test(t)) return offlineFaq('how does the analysis work');
  return null;
}

export function localAnalysisAnswer(text: string, ctx: StoredAnalysis | null, lang: Lang): { text: string; lang: Lang } | null {
  if (!ctx) return null;
  const q = normalise(text);
  const base = answerOrNull(q, ctx);
  if (!base) return null;
  if (lang === 'en') return { text: base, lang: 'en' };

  const d = { ...ctx, risk: (ctx.risk as any) ?? null };
  const parts = buildParts(lang, d);
  const t = q.toLowerCase();
  const has = (...w: string[]) => w.some(x => t.includes(x));
  let out: string | undefined;
  if (has('summary', 'overall', 'what happened', 'explain my', 'my result')) out = buildFindings(lang, d).join('\n\n');
  else if (has('rain', 'weather', 'temperature', 'moisture')) out = parts.rain;
  else if (has('drought', 'fire', 'risk', 'dry')) out = parts.risk;
  else if (has('season', 'seasonal')) out = parts.season;
  else if (has('loss', 'lost', 'less green', 'decrease', 'gain', 'greener', 'increase', 'total', 'hectare')) out = parts.area;
  else if (has('ndvi', 'vegetation', 'green')) out = parts.ndvi;
  if (out) return { text: out, lang };
  return { text: base, lang: 'en' };   // other answers are available in English only
}

export function offlineFaq(text: string): string | null {
  const t = text.toLowerCase();
  if (/ndvi/.test(t) && /(what|explain|mean|meaning|define|calculate)/.test(t)) {
    return '**NDVI** (Normalized Difference Vegetation Index) = (NIR − Red) / (NIR + Red), measured by the Sentinel-2 satellite.\n\n' +
      '- Below about 0.1: water, bare soil, buildings\n- 0.2 to 0.5: sparse or moderate vegetation\n- Above about 0.6: dense, healthy vegetation\n\nHigher NDVI means greener.';
  }
  if (/(how).*(work|analy|calculat|detect)|data source|which data|where.*data/.test(t)) {
    return '**How EcoSense AI works**\n\n1. It finds clear Sentinel-2 satellite scenes (free data from Microsoft Planetary Computer) for your two dates.\n' +
      '2. It calculates NDVI for each date. Places where NDVI moved by more than 0.1 are counted as change (red = less green, cyan = greener).\n' +
      '3. Land cover is a spectral, rule-based classification (not a trained ML model).\n4. Weather comes from Open-Meteo. If data is missing, the app says "Insufficient Data" instead of guessing.';
  }
  return null;
}
