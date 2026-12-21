import { NavLink } from 'react-router-dom';
import { Home, Globe2, BarChart3, FileText, Bot } from 'lucide-react';

const items = [
  { to: '/', label: 'Home', Icon: Home, end: true },
  { to: '/explore', label: 'Explore', Icon: Globe2 },
  { to: '/analyze', label: 'Analyze', Icon: BarChart3 },
  { to: '/reports', label: 'Reports', Icon: FileText },
  { to: '/ai-assistant', label: 'Assistant', Icon: Bot },
];

/** Phone-only tab bar (hidden on tablets and laptops). */
export default function BottomNav() {
  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#0f1419]/95 backdrop-blur border-t border-gray-800 flex" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {items.map(({ to, label, Icon, end }) => (
        <NavLink key={to} to={to} end={end}
          className={({ isActive }) => `flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] ${isActive ? 'text-green-400' : 'text-gray-400'}`}>
          <Icon className="w-5 h-5" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
