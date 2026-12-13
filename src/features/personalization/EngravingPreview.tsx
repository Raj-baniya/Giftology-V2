import { useId } from 'react';
import { Sparkles } from 'lucide-react';

export type EngravingSurfaceStyle =
  | 'laser_wood'
  | 'gold_foil'
  | 'brass_etch'
  | 'linen_stamp';

export interface EngravingPreviewProps {
  text: string;
  maxLength: number;
  styleVariant?: EngravingSurfaceStyle;
  placeholderText?: string;
}

const SURFACE_STYLES: Record<
  EngravingSurfaceStyle,
  {
    label: string;
    bgFrom: string;
    bgTo: string;
    stroke: string;
    textFill: string;
    grainOpacity: number;
  }
> = {
  laser_wood: {
    label: 'Laser-Engraved Walnut',
    bgFrom: '#5B3E2B',
    bgTo: '#472F20',
    stroke: '#7A573F',
    textFill: '#F4E5D2',
    grainOpacity: 0.16,
  },
  gold_foil: {
    label: 'Gold-Foil Monogram',
    bgFrom: '#8A5236',
    bgTo: '#6F3F28',
    stroke: '#C79B52',
    textFill: '#F1D48E',
    grainOpacity: 0.08,
  },
  brass_etch: {
    label: 'Brushed Brass Etch',
    bgFrom: '#C6A468',
    bgTo: '#A7844A',
    stroke: '#DFC48D',
    textFill: '#2E2313',
    grainOpacity: 0.12,
  },
  linen_stamp: {
    label: 'Warm Linen Blind Deboss',
    bgFrom: '#EFE8DC',
    bgTo: '#E3D8C8',
    stroke: '#CFC2AE',
    textFill: '#4A433B',
    grainOpacity: 0.1,
  },
};

export function EngravingPreview({
  text,
  maxLength,
  styleVariant = 'laser_wood',
  placeholderText = 'Aarav & Meera',
}: EngravingPreviewProps) {
  const gradientId = useId();
  const patternId = useId();
  const palette = SURFACE_STYLES[styleVariant];
  const displayText = text.trim() || placeholderText;
  const isPlaceholder = text.trim().length === 0;

  const fontSize =
    displayText.length <= 10
      ? 28
      : displayText.length <= 18
        ? 22
        : displayText.length <= 28
          ? 18
          : 15;

  return (
    <div className="space-y-2 rounded-sm border border-hairline bg-subtle/40 p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span>Live Craft Preview · {palette.label}</span>
        </span>
        <span className="text-muted tabular-nums">
          {text.length}/{maxLength}
        </span>
      </div>

      <div className="overflow-hidden rounded-sm border border-hairline bg-surface">
        <svg
          viewBox="0 0 420 112"
          role="img"
          aria-label={`Engraving preview showing ${displayText}`}
          className="h-24 w-full sm:h-28"
        >
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={palette.bgFrom} />
              <stop offset="100%" stopColor={palette.bgTo} />
            </linearGradient>
            <pattern
              id={patternId}
              width="24"
              height="6"
              patternUnits="userSpaceOnUse"
            >
              <line
                x1="0"
                y1="3"
                x2="24"
                y2="3"
                stroke="#FFFFFF"
                strokeOpacity={palette.grainOpacity}
                strokeWidth="0.6"
              />
            </pattern>
          </defs>

          <rect width="420" height="112" fill={`url(#${gradientId})`} />
          <rect width="420" height="112" fill={`url(#${patternId})`} />
          <rect
            x="10"
            y="10"
            width="400"
            height="92"
            rx="3"
            fill="none"
            stroke={palette.stroke}
            strokeOpacity="0.65"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          <text
            x="210"
            y="62"
            textAnchor="middle"
            dominantBaseline="middle"
            fill={palette.textFill}
            fillOpacity={isPlaceholder ? 0.55 : 0.96}
            style={{
              fontFamily: 'Fraunces, Georgia, serif',
              fontSize: `${fontSize}px`,
              fontWeight: 500,
              letterSpacing: '0.04em',
            }}
          >
            {displayText}
          </text>
        </svg>
      </div>
    </div>
  );
}
