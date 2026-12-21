import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

/** Small floating guide (original satellite character) -> opens the AI Assistant. */
export default function Mascot() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(true);
  if (pathname.startsWith('/ai-assistant') || pathname.startsWith('/explore')) return null;
  return (
    <div className="fixed bottom-20 md:bottom-5 right-3 md:right-5 z-40 flex items-end gap-2">
      {open && pathname === '/' && (
        <div className="hidden sm:block mascot-bubble glass-3d rounded-2xl rounded-br-sm px-4 py-3 text-xs text-gray-200 max-w-[190px] relative">
          <button onClick={() => setOpen(false)} aria-label="Close" className="absolute top-1 right-2 text-gray-500 hover:text-white">×</button>
          Hi! I'm the <b className="text-emerald-300">EcoSense AI Assistant</b>. Ask me about your analysis.
        </div>
      )}
      <Link to="/ai-assistant" title="Open AI Assistant" className="mascot float-slow block w-14 h-14 rounded-full bg-gradient-to-br from-emerald-400 to-cyan-500 shadow-[0_0_28px_rgba(16,185,129,.6)] flex items-center justify-center text-2xl hover:scale-110 transition-transform">
        <span className="mascot-eyes">🛰</span>
      </Link>
    </div>
  );
}
