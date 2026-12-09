import React, { useEffect, useState } from 'react';
import { Film } from 'lucide-react';
import { buildWeservUrl, upgradeImageUrlToHttps } from '../utils/imageProxy';

interface MediaImageProps {
  src?: string;
  alt: string;
  kind?: 'canais' | 'filmes' | 'series';
  className?: string;
  fallbackClassName?: string;
}

interface ChannelEmblemSpec {
  abbr: string;
  bg: string;
  ring: string;
  accent: string;
}

function resolveChannelEmblem(rawName: string): ChannelEmblemSpec {
  const n = rawName.toLowerCase();
  if (n.includes('globo')) {
    return {
      abbr: 'G',
      bg: 'from-[#1648C8] via-[#286BFF] to-[#16D9C0]',
      ring: 'border-[#4D88FF]/60',
      accent: 'text-white',
    };
  }
  if (n.includes('sbt')) {
    return {
      abbr: 'SBT',
      bg: 'from-[#1B3FA0] via-[#286BFF] to-[#8B5CFF]',
      ring: 'border-[#16D9C0]/50',
      accent: 'text-white',
    };
  }
  if (n.includes('record')) {
    return {
      abbr: 'REC',
      bg: 'from-[#1B2B52] via-[#2A4A8A] to-[#16D9C0]',
      ring: 'border-[#3B82F6]/50',
      accent: 'text-[#F4F7FF]',
    };
  }
  if (n.includes('band')) {
    return {
      abbr: 'BAND',
      bg: 'from-[#0D5C63] via-[#16D9C0] to-[#286BFF]',
      ring: 'border-[#16D9C0]/55',
      accent: 'text-white',
    };
  }
  if (n.includes('sportv')) {
    return {
      abbr: 'SPO',
      bg: 'from-[#0E4B68] via-[#286BFF] to-[#16D9C0]',
      ring: 'border-[#16D9C0]/60',
      accent: 'text-white',
    };
  }
  if (n.includes('espn')) {
    return {
      abbr: 'ESPN',
      bg: 'from-[#991B1B] via-[#DC2626] to-[#286BFF]',
      ring: 'border-red-400/50',
      accent: 'text-white',
    };
  }
  if (n.includes('combate') || n.includes('ufc')) {
    return {
      abbr: 'UFC',
      bg: 'from-[#3B1764] via-[#8B5CFF] to-[#286BFF]',
      ring: 'border-[#8B5CFF]/60',
      accent: 'text-white',
    };
  }
  if (n.includes('premiere')) {
    return {
      abbr: 'PRE',
      bg: 'from-[#065F46] via-[#10B981] to-[#16D9C0]',
      ring: 'border-[#16D9C0]/55',
      accent: 'text-white',
    };
  }
  if (n.includes('telecine')) {
    return {
      abbr: 'TC',
      bg: 'from-[#581C87] via-[#8B5CFF] to-[#286BFF]',
      ring: 'border-[#8B5CFF]/55',
      accent: 'text-white',
    };
  }
  if (n.includes('hbo')) {
    return {
      abbr: 'HBO',
      bg: 'from-[#18223A] via-[#263459] to-[#11182A]',
      ring: 'border-white/30',
      accent: 'text-white',
    };
  }
  if (n.includes('cnn')) {
    return {
      abbr: 'CNN',
      bg: 'from-[#7F1D1D] via-[#B91C1C] to-[#1E293B]',
      ring: 'border-red-400/45',
      accent: 'text-white',
    };
  }
  if (n.includes('discovery')) {
    return {
      abbr: 'DSC',
      bg: 'from-[#0F3D5E] via-[#0EA5E9] to-[#16D9C0]',
      ring: 'border-sky-400/50',
      accent: 'text-white',
    };
  }
  if (n.includes('cartoon')) {
    return {
      abbr: 'CN',
      bg: 'from-[#1E293B] via-[#286BFF] to-[#8B5CFF]',
      ring: 'border-white/35',
      accent: 'text-white',
    };
  }
  if (n.includes('gloob')) {
    return {
      abbr: 'GLB',
      bg: 'from-[#4338CA] via-[#8B5CFF] to-[#16D9C0]',
      ring: 'border-[#8B5CFF]/50',
      accent: 'text-white',
    };
  }

  const words = rawName
    .replace(/\b(hd|fhd|4k|sd|tv)\b/gi, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const abbr =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0] || rawName || 'TV').slice(0, 3).toUpperCase();

  return {
    abbr,
    bg: 'from-[#17213B] via-[#286BFF]/80 to-[#11182A]',
    ring: 'border-[#286BFF]/45',
    accent: 'text-[#F4F7FF]',
  };
}

export const MediaImage: React.FC<MediaImageProps> = ({
  src,
  alt,
  kind = 'filmes',
  className = 'w-full h-full object-cover',
  fallbackClassName = 'w-7 h-7 text-[#687082]',
}) => {
  // Cadeia de tentativas antes do fallback: 0 = URL original (com http->
  // https), 1 = mesma imagem via proxy images.weserv.nl (salva hosts que
  // bloqueiam hotlinking), 2 = falhou tudo -> emblema/cartão de título.
  const [stage, setStage] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setStage(0);
    setFailed(false);
  }, [src]);

  const directUrl = src ? upgradeImageUrlToHttps(src) : '';
  const currentUrl = stage === 0 ? directUrl : buildWeservUrl(directUrl);

  const handleError = () => {
    if (stage === 0) setStage(1);
    else setFailed(true);
  };

  if (!src || failed) {
    if (kind === 'canais') {
      const emblem = resolveChannelEmblem(alt);
      return (
        <div
          className={`w-full h-full max-w-[68px] max-h-[68px] aspect-square rounded-xl bg-gradient-to-br ${emblem.bg} border ${emblem.ring} flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] select-none overflow-hidden px-1`}
          aria-hidden="true"
        >
          <span
            className={`font-display font-extrabold tracking-tight leading-none text-center ${
              emblem.abbr.length >= 4
                ? 'text-[9px]'
                : emblem.abbr.length === 3
                  ? 'text-[10px]'
                  : 'text-xs'
            } ${emblem.accent}`}
          >
            {emblem.abbr}
          </span>
        </div>
      );
    }
    if (kind === 'filmes' || kind === 'series') {
      const cleanLabel = alt.trim() || (kind === 'series' ? 'Série' : 'Filme');
      return (
        <div
          className="w-full h-full bg-gradient-to-br from-[#17213B] via-[#11182A] to-[#080B16] flex flex-col items-center justify-center p-3 text-center relative overflow-hidden select-none"
          aria-hidden="true"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#286BFF] via-[#16D9C0] to-[#8B5CFF] opacity-75" />
          <Film className="w-6 h-6 text-[#286BFF]/85 mb-2 shrink-0" />
          <span className="font-display text-[11px] sm:text-xs font-bold text-[#F4F7FF] leading-snug line-clamp-3">
            {cleanLabel}
          </span>
        </div>
      );
    }
    return <Film className={fallbackClassName} aria-hidden="true" />;
  }

  return (
    <img
      src={currentUrl}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={className}
      onError={handleError}
    />
  );
};
