/**
 * Change Region Bounding Box Overlay
 * Draws geographic bounding boxes over satellite imagery
 * Red for vegetation loss, green for vegetation gain
 */

import { useState } from 'react';

interface ChangeRegion {
  id: string;
  category: string;
  bbox: { west: number; south: number; east: number; north: number };
  statistics: {
    area_hectares: number;
    pixel_count: number;
    mean_ndvi_change: number;
    std_ndvi_change: number;
  };
  visualization: {
    color: string;
    label: string;
  };
}

interface ChangeRegionOverlayProps {
  regions: ChangeRegion[];
  type: 'loss' | 'gain';
  imageBbox: { west: number; south: number; east: number; north: number };
  imageWidth: number;
  imageHeight: number;
  visible: boolean;
  activeId?: string | null;
  onSelect?: (id: string | null) => void;
}

export default function ChangeRegionOverlay({
  regions,
  type,
  imageBbox,
  imageWidth,
  imageHeight,
  visible,
  activeId = null,
  onSelect,
}: ChangeRegionOverlayProps) {
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);

  if (!visible || regions.length === 0) return null;

  // Convert geographic coordinates to pixel coordinates
  const geoToPixel = (lon: number, lat: number): { x: number; y: number } => {
    const xFraction = (lon - imageBbox.west) / (imageBbox.east - imageBbox.west);
    const yFraction = (imageBbox.north - lat) / (imageBbox.north - imageBbox.south);
    
    return {
      x: xFraction * imageWidth,
      y: yFraction * imageHeight
    };
  };

  const baseColor = type === 'loss' ? '#ff1744' : '#00e5ff'; // bright red : bright cyan (visible on dark green land)

  return (
    <svg 
      className="absolute inset-0 w-full h-full pointer-events-none"
      viewBox={`0 0 ${imageWidth} ${imageHeight}`}
      preserveAspectRatio="none"
    >
      {regions.map((region) => {
        const topLeft = geoToPixel(region.bbox.west, region.bbox.north);
        const bottomRight = geoToPixel(region.bbox.east, region.bbox.south);
        
        // Draw every box at a similar, easy-to-see size (centered on the real area).
        // The true area in hectares is shown in the list.
        const MIN_SIZE = 44, MAX_SIZE = 90;
        const rawW = bottomRight.x - topLeft.x;
        const rawH = bottomRight.y - topLeft.y;
        const width = Math.min(MAX_SIZE, Math.max(MIN_SIZE, rawW));
        const height = Math.min(MAX_SIZE, Math.max(MIN_SIZE, rawH));
        const cx = topLeft.x + rawW / 2;
        const cy = topLeft.y + rawH / 2;
        const boxX = Math.min(Math.max(cx - width / 2, 0), imageWidth - width);
        const boxY = Math.min(Math.max(cy - height / 2, 0), imageHeight - height);
        
        const isActive = activeId === region.id;
        const dimmed = activeId !== null && !isActive;
        const isSelected = selectedRegion === region.id || isActive;

        return (
          <g key={region.id}>
            {/* White halo so the box stands out on dark green land */}
            <rect
              x={boxX}
              y={boxY}
              width={width}
              height={height}
              fill="none"
              stroke="white"
              strokeWidth={(isActive ? 5 : type === 'loss' ? 7 : 5) + 2}
              strokeOpacity={dimmed ? 0.1 : 0.55}
              className="pointer-events-none"
            />
            {/* Bounding box rectangle */}
            <rect
              x={boxX}
              y={boxY}
              width={width}
              height={height}
              fill="none"
              stroke={isActive ? '#facc15' : baseColor}
              strokeWidth={isActive ? 5 : isSelected ? 5 : type === 'loss' ? 5 : 3}
              strokeOpacity={dimmed ? 0.35 : 1}
              className="pointer-events-auto cursor-pointer hover:stroke-white transition-all"
              onClick={() => onSelect && onSelect(isActive ? null : region.id)}
              onMouseEnter={(e) => {
                e.currentTarget.style.strokeOpacity = '1';
                e.currentTarget.style.strokeWidth = '3';
                setSelectedRegion(region.id);
              }}
              onMouseLeave={(e) => {
                if (!isSelected) {
                  e.currentTarget.style.strokeOpacity = '1';
                  e.currentTarget.style.strokeWidth = type === 'loss' ? '5' : '3';
                }
                setSelectedRegion(null);
              }}
            />
            
            {/* Fill with low opacity */}
            <rect
              x={boxX}
              y={boxY}
              width={width}
              height={height}
              fill={baseColor}
              fillOpacity={isActive ? 0.45 : dimmed ? 0.05 : isSelected ? 0.3 : type === 'loss' ? 0.28 : 0.15}
              className="pointer-events-none"
            />

            {/* Tooltip on hover */}
            {isSelected && (
              <g>
                <rect
                  x={boxX + 5}
                  y={boxY + 5}
                  width={180}
                  height={70}
                  fill="rgba(0, 0, 0, 0.9)"
                  stroke={baseColor}
                  strokeWidth={1}
                  rx={4}
                  className="pointer-events-none"
                />
                <text
                  x={boxX + 10}
                  y={boxY + 20}
                  fill="white"
                  fontSize="11"
                  fontWeight="bold"
                  className="pointer-events-none"
                >
                  {region.visualization.label}
                </text>
                <text
                  x={boxX + 10}
                  y={boxY + 36}
                  fill="#d1d5db"
                  fontSize="10"
                  className="pointer-events-none"
                >
                  Area: {region.statistics.area_hectares.toFixed(2)} ha
                </text>
                <text
                  x={boxX + 10}
                  y={boxY + 50}
                  fill="#d1d5db"
                  fontSize="10"
                  className="pointer-events-none"
                >
                  Change: {type === 'gain' ? '+' : ''}{region.statistics.mean_ndvi_change.toFixed(4)}
                </text>
                <text
                  x={boxX + 10}
                  y={boxY + 64}
                  fill="#9ca3af"
                  fontSize="9"
                  fontFamily="monospace"
                  className="pointer-events-none"
                >
                  [{region.bbox.west.toFixed(4)}, {region.bbox.south.toFixed(4)}]
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
