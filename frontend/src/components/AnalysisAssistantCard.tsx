/**
 * Left side of the AI Assistant page: the latest analysis in English / Kannada / Hindi,
 * plus quick questions answered from that analysis (rule-based, no AI model needed).
 */
import { useEffect, useState } from 'react';
import apiService from '../services/api';
import { computeRisk } from './DroughtRiskCard';
import { Link } from 'react-router-dom';
import { useAnalysisContext, setAnalysisContext } from './analysisContext';
import AskAnalysis from './AskAnalysis';
import { buildFindings, LANG_CODE } from './summaryText';
import type { Lang } from './summaryText';

export default function AnalysisAssistantCard() {
  const ctx = useAnalysisContext();
  const [lang, setLang] = useState<Lang>('en');
  const [speaking, setSpeaking] = useState(false);
  const stop = () => { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } setSpeaking(false); };
  useEffect(() => stop, []);                         // stop talking when leaving the page
  useEffect(() => { stop(); }, [lang]);              // stop when the language changes

  // Weather may not have been ready when the analysis was saved - fetch it here (server caches it)
  useEffect(() => {
    if (!ctx || ctx.rain30 != null || ctx.lat === undefined || ctx.lon === undefined) return;
    let alive = true;
    apiService.getEnvironmentalData({ latitude: ctx.lat, longitude: ctx.lon, location_name: ctx.location })
      .then((r: any) => {
        if (!alive || !r?.success) return;
        const w = r.data;
        const risk = computeRisk({ ndvi: ctx.lMean, ndviChange: ctx.eMean !== undefined && ctx.lMean !== undefined ? ctx.lMean - ctx.eMean : undefined,
          rain30: w.rainfall_30day, soil: w.soil_moisture, temp: w.temperature });
        setAnalysisContext({ ...ctx, rain7: w.rainfall_7day, rain30: w.rainfall_30day, temp: w.temperature, soil: w.soil_moisture, risk: risk?.level ?? null });
      }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx?.savedAt]);

  if (!ctx) {
    return (
      <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-5 text-sm text-gray-300">
        <h3 className="text-white font-semibold mb-2">Your latest analysis</h3>
        No analysis yet. Open <Link to="/analyze" className="text-green-400 underline">Analyze</Link>, run an analysis, and it will appear here
        with a summary in English, Kannada and Hindi, and quick answers.
      </div>
    );
  }
  const findings = buildFindings(lang, { ...ctx, risk: (ctx.risk as any) ?? null });
  const speak = () => {
    if (speaking) { stop(); return; }
    try {
      const sy = window.speechSynthesis; sy.cancel();
      const u = new SpeechSynthesisUtterance(findings.join(' ')); u.lang = LANG_CODE[lang];
      u.onend = () => setSpeaking(false); u.onerror = () => setSpeaking(false);
      setSpeaking(true); sy.speak(u);
    } catch { setSpeaking(false); }
  };
  return (
    <div className="space-y-4">
      <div className="bg-[#10261c] border border-green-800/50 rounded-xl p-4">
        <div className="text-white font-semibold">{ctx.location}</div>
        <div className="text-xs text-gray-400 mb-3">{ctx.eDate} vs {ctx.lDate} · saved {new Date(ctx.savedAt).toLocaleTimeString()}</div>
        <div className="flex items-center gap-1 mb-3 flex-wrap">
          {([['en', 'English'], ['kn', 'ಕನ್ನಡ'], ['hi', 'हिन्दी']] as [Lang, string][]).map(([k, label]) => (
            <button key={k} onClick={() => setLang(k)}
              style={{ fontFamily: '"Nirmala UI","Noto Sans Kannada","Noto Sans Devanagari",system-ui,sans-serif' }} className={`px-3 py-1 text-xs rounded-full border ${lang === k ? 'bg-green-600 border-green-500 text-white' : 'border-gray-600 text-gray-300 hover:border-green-500'}`}>{label}</button>
          ))}
          <button onClick={speak} title="Needs a voice for this language in your browser"
            className={`px-3 py-1 text-xs rounded-full border ${speaking ? 'bg-red-600 border-red-500 text-white' : 'border-gray-600 text-gray-300 hover:border-green-500'}`}>{speaking ? '⏹ Stop' : '🔊 Listen'}</button>
        </div>
        <ul className="text-sm text-gray-200 space-y-1.5 list-disc pl-5" style={{ fontFamily: '"Nirmala UI","Noto Sans Kannada","Noto Sans Devanagari",system-ui,sans-serif' }}>{findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
        {lang !== 'en' && <p className="text-[11px] text-gray-500 mt-2">Fixed sentence templates filled with the real numbers (not machine translation).</p>}
      </div>
      <div className="bg-[#1a2332] border border-gray-700 rounded-xl p-4">
        <h3 className="text-white font-semibold mb-1">Ask about this analysis</h3>
        <p className="text-xs text-gray-400 mb-3">Answers come only from the numbers of the analysis (rule-based, works without Ollama).</p>
        <AskAnalysis data={ctx} />
      </div>
    </div>
  );
}
