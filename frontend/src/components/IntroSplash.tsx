import { useEffect, useState } from 'react';
import ThreeGlobe from './ThreeGlobe';

const seen = () => false; // intro plays on every page load / refresh

/** ~4 s intro: satellite scans the Earth, progress bar, title. Plays on every page load or refresh. */
export default function IntroSplash() {
  const [show, setShow] = useState(!seen());
  const [pct, setPct] = useState(0);
  const [out, setOut] = useState(false);

  const close = () => {
    setOut(true);
    setTimeout(() => setShow(false), 600);
  };

  useEffect(() => {
    if (!show) return;
    const t0 = performance.now();
    const id = setInterval(() => {
      const p = Math.min(100, Math.round(((performance.now() - t0) / 3600) * 100));
      setPct(p);
      if (p >= 100) { clearInterval(id); setTimeout(close, 450); }
    }, 40);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  if (!show) return null;
  const msg = pct < 35 ? 'Locating region…' : pct < 70 ? 'Reading Sentinel-2 bands…' : pct < 100 ? 'Computing NDVI…' : 'Ready';

  return (
    <div className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#05090d] transition-opacity duration-500 ${out ? 'opacity-0' : 'opacity-100'}`}>
      <div className="absolute inset-0 intro-grid" />
      <div className="intro-stars" />
      <div className="relative w-[300px] h-[300px] sm:w-[340px] sm:h-[340px]">
        <div className="absolute -inset-10 rounded-full bg-emerald-500/20 blur-3xl intro-pulse" />
        <div className="absolute -inset-6 rounded-full border border-dashed border-emerald-400/40 intro-orbit" />
        <div className="absolute -inset-12 rounded-full border border-cyan-400/20 intro-orbit-rev" />
        <div className="absolute inset-0"><ThreeGlobe /></div>
        <div className="absolute inset-3 rounded-full overflow-hidden pointer-events-none"><div className="intro-scan" /></div>
        <div className="absolute -inset-6 intro-orbit pointer-events-none"><span className="intro-sat">🛰</span></div>
        <div className="intro-corner tl" /><div className="intro-corner tr" /><div className="intro-corner bl" /><div className="intro-corner br" />
      </div>
      <h1 className="relative mt-14 text-4xl sm:text-5xl font-extrabold intro-title text-white text-glow">
        EcoSense <span className="text-emerald-400">AI</span>
      </h1>
      <p className="relative mt-2 text-sm text-gray-400">Intelligent Ecosystem Monitoring</p>
      <div className="relative mt-8 w-72">
        <div className="flex justify-between text-xs text-emerald-300 mb-1.5"><span>{msg}</span><span>{pct}%</span></div>
        <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 shadow-[0_0_12px_rgba(52,211,153,.8)]" style={{ width: pct + '%' }} /></div>
      </div>
      <button onClick={close} className="absolute bottom-8 right-8 text-xs text-gray-400 hover:text-white border border-white/15 rounded-full px-4 py-1.5">Skip ›</button>
    </div>
  );
}
