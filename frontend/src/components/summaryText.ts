/**
 * Fixed sentence templates (English / Kannada / Hindi) filled with the real numbers of the analysis.
 * These are templates, not machine translation, so the wording is always the same and checked.
 */
export type Lang = 'en' | 'kn' | 'hi';
export type Part = 'ndvi' | 'area' | 'season' | 'rain' | 'risk';

export interface SummaryData {
  eMean?: number; lMean?: number;
  gainHa: number; lossHa: number; totalHa: number;
  monthGap: number;
  rain7?: number | null; rain30?: number | null;
  risk?: 'Low' | 'Medium' | 'High' | null;
}

const fmt = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d });

export function buildParts(lang: Lang, d: SummaryData): Partial<Record<Part, string>> {
  const o: Partial<Record<Part, string>> = {};
  const hasN = d.eMean !== undefined && d.lMean !== undefined;
  const diff = hasN ? (d.lMean as number) - (d.eMean as number) : 0;
  const ds = `${diff >= 0 ? '+' : ''}${diff.toFixed(3)}`;
  const gp = d.totalHa > 0 ? ((d.gainHa / d.totalHa) * 100).toFixed(1) : '0';
  const lp = d.totalHa > 0 ? ((d.lossHa / d.totalHa) * 100).toFixed(1) : '0';
  const e = hasN ? d.eMean!.toFixed(3) : '';
  const l = hasN ? d.lMean!.toFixed(3) : '';

  if (lang === 'en') {
    if (hasN) o.ndvi = `Average NDVI went from ${e} to ${l} (${ds}).`;
    if (d.totalHa > 0) o.area = `${fmt(d.gainHa)} ha (${gp}%) greener, ${fmt(d.lossHa)} ha (${lp}%) less green, the rest stable.`;
    if (d.monthGap >= 3) o.season = `The two dates are ${d.monthGap} months apart in the year, so part of the change may simply be the season (wet vs dry).`;
    if (d.rain30 != null) o.rain = `Rain: ${(d.rain7 ?? 0).toFixed(1)} mm in the last 7 days and ${d.rain30.toFixed(1)} mm in the last 30 days.`;
    if (d.risk) o.risk = `Drought / fire risk (rule-based indicator): ${d.risk}.`;
  } else if (lang === 'hi') {
    if (hasN) o.ndvi = `औसत वनस्पति सूचकांक (NDVI) ${e} से ${l} हो गया (${ds}).`;
    if (d.totalHa > 0) o.area = `${fmt(d.gainHa)} हेक्टेयर (${gp}%) क्षेत्र अधिक हरा हुआ, ${fmt(d.lossHa)} हेक्टेयर (${lp}%) कम हरा हुआ, बाकी स्थिर रहा।`;
    if (d.monthGap >= 3) o.season = `दोनों तारीखें साल के अलग-अलग मौसम में हैं (${d.monthGap} महीने का अंतर), इसलिए बदलाव का कुछ हिस्सा मौसम (बरसात/सूखा) के कारण हो सकता है।`;
    if (d.rain30 != null) o.rain = `वर्षा: पिछले 7 दिनों में ${(d.rain7 ?? 0).toFixed(1)} मिमी और पिछले 30 दिनों में ${d.rain30.toFixed(1)} मिमी।`;
    if (d.risk) o.risk = `सूखा / आग का जोखिम (नियम-आधारित संकेतक): ${{ Low: 'कम', Medium: 'मध्यम', High: 'अधिक' }[d.risk]}।`;
  } else {
    if (hasN) o.ndvi = `ಸರಾಸರಿ ಸಸ್ಯ ಸೂಚ್ಯಂಕ (NDVI) ${e} ರಿಂದ ${l} ಕ್ಕೆ ಬದಲಾಗಿದೆ (${ds}).`;
    if (d.totalHa > 0) o.area = `${fmt(d.gainHa)} ಹೆಕ್ಟೇರ್ (${gp}%) ಪ್ರದೇಶ ಹೆಚ್ಚು ಹಸಿರಾಗಿದೆ, ${fmt(d.lossHa)} ಹೆಕ್ಟೇರ್ (${lp}%) ಕಡಿಮೆ ಹಸಿರಾಗಿದೆ, ಉಳಿದದ್ದು ಸ್ಥಿರವಾಗಿದೆ.`;
    if (d.monthGap >= 3) o.season = `ಎರಡು ದಿನಾಂಕಗಳು ವರ್ಷದ ಬೇರೆ ಬೇರೆ ಋತುಗಳಲ್ಲಿವೆ (${d.monthGap} ತಿಂಗಳ ಅಂತರ), ಆದ್ದರಿಂದ ಬದಲಾವಣೆಯ ಒಂದು ಭಾಗ ಋತುವಿನ (ಮಳೆ/ಒಣ) ಕಾರಣದಿಂದ ಇರಬಹುದು.`;
    if (d.rain30 != null) o.rain = `ಮಳೆ: ಕಳೆದ 7 ದಿನಗಳಲ್ಲಿ ${(d.rain7 ?? 0).toFixed(1)} ಮಿ.ಮೀ ಮತ್ತು ಕಳೆದ 30 ದಿನಗಳಲ್ಲಿ ${d.rain30.toFixed(1)} ಮಿ.ಮೀ.`;
    if (d.risk) o.risk = `ಬರ / ಬೆಂಕಿ ಅಪಾಯ (ನಿಯಮ-ಆಧಾರಿತ ಸೂಚಕ): ${{ Low: 'ಕಡಿಮೆ', Medium: 'ಮಧ್ಯಮ', High: 'ಹೆಚ್ಚು' }[d.risk]}.`;
  }
  return o;
}

const ORDER: Part[] = ['ndvi', 'area', 'season', 'rain', 'risk'];
export function buildFindings(lang: Lang, d: SummaryData): string[] {
  const p = buildParts(lang, d);
  return ORDER.map(k => p[k]).filter((x): x is string => !!x);
}

export const LANG_CODE: Record<Lang, string> = { en: 'en-IN', kn: 'kn-IN', hi: 'hi-IN' };
export const LANG_LABEL: Record<Lang, string> = { en: 'English', kn: 'ಕನ್ನಡ', hi: 'हिन्दी' };
