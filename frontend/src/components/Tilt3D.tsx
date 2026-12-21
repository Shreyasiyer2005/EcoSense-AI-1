/**
 * Tilt3D - a card that tilts toward the mouse (perspective) with a moving light glare.
 * Does nothing on touch screens or when the system asks for reduced motion.
 */
import { useRef } from 'react';
import type { ReactNode, CSSProperties } from 'react';

interface Props {
  children: ReactNode;
  className?: string;
  max?: number;          // maximum tilt in degrees
  style?: CSSProperties;
}

export default function Tilt3D({ children, className = '', max = 8, style }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const glare = useRef<HTMLDivElement>(null);
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const move = (e: React.MouseEvent) => {
    if (reduce || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    ref.current.style.transform = `perspective(900px) rotateX(${(0.5 - py) * max * 2}deg) rotateY(${(px - 0.5) * max * 2}deg) translateZ(0) scale(1.02)`;
    if (glare.current) {
      glare.current.style.opacity = '1';
      glare.current.style.background = `radial-gradient(circle at ${px * 100}% ${py * 100}%, rgba(255,255,255,0.16), transparent 55%)`;
    }
  };
  const leave = () => {
    if (ref.current) ref.current.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale(1)';
    if (glare.current) glare.current.style.opacity = '0';
  };

  return (
    <div ref={ref} onMouseMove={move} onMouseLeave={leave}
      className={`tilt-3d relative ${className}`} style={style}>
      {children}
      <div ref={glare} className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-200" />
    </div>
  );
}
