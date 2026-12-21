/**
 * Main Dashboard - Analyze Page (Redesigned)
 * Dedicated analysis workspace without globe or sidebars
 * Focus on satellite analysis with maximum screen space
 * Supports universal location search (PIN codes, place names, coordinates)
 */

import { useState, useEffect, useMemo } from 'react';
import { MapPin, ArrowLeft, Crop, X } from 'lucide-react';
import AreaPickerModal, { areaToBbox } from '../components/AreaPickerModal';
import type { Area } from '../components/AreaPickerModal';
import SatelliteAnalysisPanelV2 from '../components/SatelliteAnalysisPanelV2';
import LocationSearchBar from '../components/LocationSearchBar';
import { useLocation as useRouterLocation, useNavigate } from 'react-router-dom';

interface SelectedLocation {
  name: string;
  latitude: number;
  longitude: number;
}

export default function MainDashboard() {
  const routerLocation = useRouterLocation();
  const navigate = useNavigate();

  const [baseLocation, setSelectedLocation] = useState<SelectedLocation>({
    name: 'Gonikoppal',
    latitude: 12.1833,
    longitude: 75.9276
  });
  // Area drawn by the user on the map (null = default square around the place)
  const [customArea, setCustomArea] = useState<Area | null>(null);
  const [showPicker, setShowPicker] = useState(false);

  const selectedLocation: SelectedLocation = useMemo(() => customArea
    ? { name: `${baseLocation.name} (custom area)`, latitude: customArea.lat, longitude: customArea.lon }
    : baseLocation, [baseLocation, customArea]);

  // Stable object: a new bbox object on every render used to restart image loading forever
  const analysisBbox = useMemo(() => customArea ? areaToBbox(customArea) : ({
    west: baseLocation.longitude - 0.05,
    south: baseLocation.latitude - 0.05,
    east: baseLocation.longitude + 0.05,
    north: baseLocation.latitude + 0.05
  }), [baseLocation.longitude, baseLocation.latitude, customArea]);

  const [satelliteProducts] = useState<any[]>([]);
  const [loading] = useState(false);

  // Check if location was passed from Explore page
  useEffect(() => {
    if (routerLocation.state?.location) {
      const loc = routerLocation.state.location;
      setCustomArea(null);
      setSelectedLocation({
        name: loc.name,
        latitude: loc.latitude,
        longitude: loc.longitude
      });
    }
  }, [routerLocation.state]);

  return (
    <div className="bg-gradient-to-br from-[#0a0e14] via-[#0f1419] to-[#141d2a] h-full overflow-hidden max-md:h-auto max-md:min-h-full max-md:overflow-visible flex flex-col">
      {/* Header Bar with Location Search */}
      <div className="bg-[#1a2332] border-b border-gray-800 px-3 md:px-6 py-3 md:py-4 flex-shrink-0">
        <div className="flex flex-col md:flex-row items-start justify-between gap-2 md:gap-4">
          <div className="flex flex-col md:flex-row items-start gap-2 md:gap-4 flex-1 w-full min-w-0">
            <button
              onClick={() => navigate('/explore')}
              className="flex items-center gap-2 px-3 py-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded-lg transition-colors flex-shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="text-sm">Back to Explore</span>
            </button>

            <div className="hidden md:block h-auto w-px bg-gray-700 flex-shrink-0 self-stretch"></div>

            {/* Location Info and Search */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-3">
                <MapPin className="w-5 h-5 text-green-500 flex-shrink-0" />
                <div className="min-w-0">
                  <h1 className="text-lg font-bold text-white truncate">{selectedLocation.name}</h1>
                  <p className="text-xs text-gray-400">
                    {selectedLocation.latitude.toFixed(4)}°N, {selectedLocation.longitude.toFixed(4)}°E
                  </p>
                </div>
              </div>

              {/* Universal Location Search */}
              <LocationSearchBar
                onLocationSelect={(location) => {
                  console.log('[MainDashboard] Location selected:', location);
                  setCustomArea(null);
                  setSelectedLocation(location);
                }}
                initialValue=""
                placeholder="Search: PIN code, place name, or coordinates..."
              />
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                <button onClick={() => setShowPicker(true)}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs bg-green-600/20 hover:bg-green-600/30 border border-green-500/50 text-green-200 rounded-lg">
                  <Crop className="w-3.5 h-3.5" /> Draw your own area on the map
                </button>
                {customArea && (
                  <span className="flex items-center gap-2 text-xs text-green-300 bg-green-900/30 border border-green-700/50 rounded-full px-3 py-1">
                    Custom area: {customArea.sideKm.toFixed(1)} × {customArea.sideKm.toFixed(1)} km ({Math.round(customArea.sideKm * customArea.sideKm * 100).toLocaleString()} ha)
                    <button onClick={() => setCustomArea(null)} title="Back to the default square" className="hover:text-white"><X className="w-3.5 h-3.5" /></button>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-gray-500 flex-shrink-0 mt-2">
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
            <span>Analysis Ready</span>
          </div>
        </div>
      </div>

      {showPicker && (
        <AreaPickerModal
          center={{ latitude: selectedLocation.latitude, longitude: selectedLocation.longitude }}
          initial={customArea}
          onApply={(a) => { setCustomArea(a); setShowPicker(false); }}
          onClose={() => setShowPicker(false)}
        />
      )}

      {/* Main Analysis Workspace - Full Width */}
      <div className="flex-1 min-h-0 overflow-hidden max-md:overflow-visible">
        <SatelliteAnalysisPanelV2
          selectedLocation={selectedLocation}
          satelliteProducts={satelliteProducts}
          loading={loading}
          onComparisonComplete={() => {}}
          bbox={analysisBbox}
        />
      </div>
    </div>
  );
}
