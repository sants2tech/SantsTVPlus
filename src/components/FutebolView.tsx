// SantsTV+ — Aba Futebol: central de partidas do repositório FutebolAoVivo.
// Os dados vêm ao vivo do JSON publicado na branch `dados` do repositório
// (atualizado a cada 5 min pelo GitHub Actions, a partir do Football-Data.org).
// O repositório não fornece streams — nenhum evento tem canal com link —
// por isso esta aba é uma central de partidas (ao vivo / em breve /
// resultados), sem player. Estilo Dark Neon do app, mesmos componentes
// visuais das outras abas.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Trophy } from 'lucide-react';
import {
  FUTEBOL_REFRESH_MS,
  clearFutebolCache,
  featuredFutebolEvento,
  formatFutebolDate,
  formatFutebolMinute,
  getFutebolDados,
  splitFutebolEventos,
  type FutebolDados,
  type FutebolEvento,
} from '../services/futebolApi';
import { MediaImage } from './MediaImage';

function Crest({ src, name, size }: { src: string; name: string; size: string }) {
  return (
    <div
      className={`${size} rounded-xl bg-[#080B16] border border-white/[0.08] flex items-center justify-center p-1 shrink-0`}
    >
      <MediaImage
        src={src}
        alt={name}
        kind="canais"
        className="w-full h-full object-contain"
        fallbackClassName="w-5 h-5 text-[#286BFF]"
      />
    </div>
  );
}

function ChannelChips({ channels, limit = 3 }: { channels: FutebolEvento['channels']; limit?: number }) {
  if (!channels.length) {
    return <span className="text-[11px] text-[#8E9BB8]">Canal não informado</span>;
  }
  return (
    <span className="flex gap-1.5 flex-wrap justify-end">
      {channels.slice(0, limit).map((ch) => (
        <span
          key={ch.nome}
          className="bg-[#8B5CFF]/15 text-[#D5B8FF] border border-[#8B5CFF]/25 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
        >
          {ch.nome}
        </span>
      ))}
    </span>
  );
}

function StatusLabel({ evento }: { evento: FutebolEvento }) {
  if (evento.status === 'ao_vivo') {
    return (
      <span className="text-[10px] font-extrabold text-[#FF7285] whitespace-nowrap">
        {formatFutebolMinute(evento)}
      </span>
    );
  }
  if (evento.status === 'em_breve') {
    return (
      <span className="text-[10px] font-extrabold text-[#16D9C0] whitespace-nowrap">
        {formatFutebolDate(evento.utcDate)}
      </span>
    );
  }
  return (
    <span className="text-[10px] font-extrabold text-[#8E9BB8] whitespace-nowrap">FIM</span>
  );
}

function MatchCard({ evento }: { evento: FutebolEvento }) {
  const live = evento.status === 'ao_vivo';
  const soon = evento.status === 'em_breve';
  return (
    <article className="scroll-snap-align-start rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#151722] to-[#10121A] p-4 min-w-[255px] max-w-[320px] flex-1">
      <div className="flex items-center justify-between gap-2 mb-4">
        <span className="flex items-center gap-1.5 min-w-0 text-[11px] text-[#8E9BB8] font-semibold">
          <span className="w-[17px] h-[17px] shrink-0 flex items-center justify-center">
            <MediaImage
              src={evento.competition.emblem}
              alt={evento.competition.name}
              kind="canais"
              className="w-full h-full object-contain"
              fallbackClassName="w-3.5 h-3.5 text-[#286BFF]"
            />
          </span>
          <span className="truncate">{evento.competition.name}</span>
        </span>
        <StatusLabel evento={evento} />
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="text-center min-w-0">
          <div className="flex justify-center">
            <Crest src={evento.home.crest} name={evento.home.name} size="w-10 h-10" />
          </div>
          <b className="block text-xs font-bold text-[#F4F7FF] mt-1.5 truncate">
            {evento.home.name || 'Mandante'}
          </b>
        </div>
        <div className="text-center">
          <div className="text-[17px] font-extrabold text-white whitespace-nowrap">
            {soon ? '×' : `${evento.score.home ?? '–'} : ${evento.score.away ?? '–'}`}
          </div>
          <small className="block text-[10px] font-semibold text-[#8E9BB8]">
            {soon ? 'VS' : 'PLACAR'}
          </small>
        </div>
        <div className="text-center min-w-0">
          <div className="flex justify-center">
            <Crest src={evento.away.crest} name={evento.away.name} size="w-10 h-10" />
          </div>
          <b className="block text-xs font-bold text-[#F4F7FF] mt-1.5 truncate">
            {evento.away.name || 'Visitante'}
          </b>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3 mt-4">
        <span className="text-[11px] text-[#8E9BB8] tabular-nums">
          {formatFutebolDate(evento.utcDate)}
        </span>
        <ChannelChips channels={evento.channels} />
      </div>
      {live && (
        <div className="mt-3 flex items-center gap-1.5 text-[11px] font-bold text-[#FF7285]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF425D] animate-pulse" />
          Ao vivo agora
        </div>
      )}
    </article>
  );
}

function FeaturedMatch({ evento }: { evento: FutebolEvento }) {
  const live = evento.status === 'ao_vivo';
  return (
    <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-[#121D3D] via-[#0E1630] to-[#090D1C] border border-[#286BFF]/30 p-6 sm:p-8 min-h-[250px] flex flex-col justify-between">
      <div
        className="pointer-events-none absolute -right-12 -top-12 w-72 h-72 rounded-full bg-[#286BFF]/22 blur-[80px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -left-10 -bottom-16 w-64 h-64 rounded-full bg-[#16D9C0]/16 blur-[80px]"
        aria-hidden="true"
      />
      <div className="relative z-10 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-xs font-bold text-[#D5D2E2]">
          <span className="w-[23px] h-[23px] flex items-center justify-center">
            <MediaImage
              src={evento.competition.emblem}
              alt={evento.competition.name}
              kind="canais"
              className="w-full h-full object-contain"
              fallbackClassName="w-4 h-4 text-[#286BFF]"
            />
          </span>
          {evento.competition.name}
        </span>
        <span
          className={`text-[10px] font-extrabold tracking-wider rounded-full px-2.5 py-1.5 border ${
            live
              ? 'bg-[#FF425D]/15 text-[#FF7285] border-[#FF425D]/40'
              : 'bg-[#16D9C0]/10 text-[#16D9C0] border-[#16D9C0]/30'
          }`}
        >
          {live ? '● AO VIVO' : formatFutebolMinute(evento)}
        </span>
      </div>

      <div className="relative z-10 grid grid-cols-[1fr_auto_1fr] items-center gap-5 max-w-3xl mx-auto w-full my-6">
        <div className="text-center min-w-0">
          <div className="flex justify-center">
            <Crest src={evento.home.crest} name={evento.home.name} size="w-[76px] h-[76px]" />
          </div>
          <div className="text-base font-extrabold text-white mt-3 break-words">
            {evento.home.name || 'Mandante'}
          </div>
        </div>
        <div className="text-center min-w-[150px]">
          <strong className="text-4xl sm:text-5xl font-extrabold text-white tracking-wider">
            {evento.status === 'em_breve'
              ? 'VS'
              : `${evento.score.home ?? '–'} : ${evento.score.away ?? '–'}`}
          </strong>
          <small className="block text-[11px] text-[#B5B6C7] mt-1">
            {live ? formatFutebolMinute(evento) : formatFutebolDate(evento.utcDate)}
          </small>
        </div>
        <div className="text-center min-w-0">
          <div className="flex justify-center">
            <Crest src={evento.away.crest} name={evento.away.name} size="w-[76px] h-[76px]" />
          </div>
          <div className="text-base font-extrabold text-white mt-3 break-words">
            {evento.away.name || 'Visitante'}
          </div>
        </div>
      </div>

      <div className="relative z-10 flex justify-center gap-2 flex-wrap">
        <ChannelChips channels={evento.channels} limit={4} />
      </div>
    </div>
  );
}

function Rail({
  title,
  count,
  events,
  emptyTitle,
  emptyDetail,
}: {
  title: string;
  count: number;
  events: FutebolEvento[];
  emptyTitle: string;
  emptyDetail: string;
}) {
  return (
    <section aria-label={title}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-display text-base sm:text-lg font-bold text-[#F4F7FF] flex items-center gap-2.5">
          <span className="w-1 h-5 rounded-lg bg-[#286BFF]" aria-hidden="true" />
          {title}
        </h3>
        <span className="text-[11px] text-[#8E9BB8] bg-white/[0.04] px-2.5 py-1 rounded-full tabular-nums">
          {count} {count === 1 ? 'jogo' : 'jogos'}
        </span>
      </div>
      {!events.length ? (
        <div className="rounded-2xl border border-dashed border-[#343849] bg-white/[0.02] p-6 text-center">
          <b className="block text-sm text-[#E4E6EF]">{emptyTitle}</b>
          <span className="text-xs text-[#8E9BB8]">{emptyDetail}</span>
        </div>
      ) : (
        <div className="flex gap-3.5 overflow-x-auto sants-scroll pb-3.5 snap-x">
          {events.map((ev) => (
            <MatchCard key={ev.id} evento={ev} />
          ))}
        </div>
      )}
    </section>
  );
}

export const FutebolView: React.FC = () => {
  const [data, setData] = useState<FutebolDados | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const mountedRef = useRef(true);

  const load = useCallback(async (force = false) => {
    if (force) {
      clearFutebolCache();
      setRefreshing(true);
    }
    try {
      const next = await getFutebolDados();
      if (!mountedRef.current) return;
      setData(next);
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Falha ao buscar partidas');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    const timer = globalThis.setInterval(() => void load(), FUTEBOL_REFRESH_MS);
    return () => {
      mountedRef.current = false;
      globalThis.clearInterval(timer);
    };
  }, [load]);

  const split = data ? splitFutebolEventos(data.eventos) : { live: [], soon: [], finished: [] };
  const featured = data ? featuredFutebolEvento(data.eventos) : null;

  return (
    <section className="h-full flex flex-col overflow-hidden bg-[#080B16]" aria-label="Futebol ao vivo">
      {/* Pinned Top Bar */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06] bg-[#080B16]">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
              Futebol
            </h1>
            <p className="text-xs text-[#8E9BB8] mt-0.5">
              Partidas ao vivo e próximos jogos · Fonte: {data?.fonte || 'Football-Data.org'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:block text-[11px] text-[#8E9BB8] tabular-nums">
              {loading
                ? 'Buscando partidas…'
                : data?.atualizado
                  ? `Atualizado ${formatFutebolDate(data.atualizado)}`
                  : 'Dados iniciais'}
            </span>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-white/[0.07] bg-[#11182A] text-[#DFE3EF] hover:border-[#286BFF] transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-5 space-y-7">
        {loading && !data ? (
          <div className="rounded-2xl bg-[#11182A] border border-white/[0.06] p-8 text-center text-sm text-[#8E9BB8]">
            A carregar partidas…
          </div>
        ) : error && !data ? (
          <div className="rounded-2xl bg-[#11182A] border border-white/[0.06] p-8 text-center">
            <b className="block text-sm text-[#F4F7FF]">Não foi possível carregar os jogos</b>
            <span className="block text-xs text-[#8E9BB8] mt-1">
              Verifique a publicação dos dados e tente novamente.
            </span>
            <button
              type="button"
              onClick={() => void load(true)}
              className="mt-4 px-5 py-2 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-sm font-semibold cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        ) : !featured && !split.live.length && !split.soon.length && !split.finished.length ? (
          <div className="rounded-2xl border border-dashed border-[#343849] bg-white/[0.02] p-8 text-center">
            <b className="block text-sm text-[#E4E6EF]">Nenhuma partida disponível no momento</b>
            <span className="block text-xs text-[#8E9BB8] mt-1">
              Assim que houver jogos, eles aparecerão aqui. A lista é atualizada automaticamente.
            </span>
          </div>
        ) : (
          <>
            {featured && <FeaturedMatch evento={featured} />}
            <Rail
              title="Ao vivo agora"
              count={split.live.length}
              events={split.live}
              emptyTitle="Nenhum jogo ao vivo neste momento"
              emptyDetail="A lista será atualizada automaticamente."
            />
            <Rail
              title="Começa em breve"
              count={split.soon.length}
              events={split.soon}
              emptyTitle="Nenhuma partida programada"
              emptyDetail="A lista será atualizada automaticamente."
            />
            {split.finished.length > 0 && (
              <Rail
                title="Resultados recentes"
                count={split.finished.length}
                events={split.finished}
                emptyTitle="Sem resultados recentes"
                emptyDetail="A lista será atualizada automaticamente."
              />
            )}
            <p className="text-[11px] text-[#737B8D] flex items-center gap-1.5 pb-2">
              <Trophy className="w-3.5 h-3.5 text-[#286BFF]" />
              Fonte: {data?.fonte || 'Football-Data.org'} · Cobertura conforme o plano da API.
            </p>
          </>
        )}
      </div>
    </section>
  );
};
