import React, { useMemo, useState } from 'react';
import { ChevronDown, MapPin, Shield, Users } from 'lucide-react';
import { ArcSpinner } from './CustomIcons';

export interface MatchGoalEvent {
  clock: string;
  teamName: string;
  homeAway: 'home' | 'away';
  scorer: string;
  isPenalty?: boolean;
  isOwnGoal?: boolean;
}

export interface MatchStatRow {
  key: string;
  label: string;
  home: string;
  away: string;
  homeNum: number;
  awayNum: number;
  isPercent?: boolean;
}

export interface RosterPlayer {
  jersey: string;
  name: string;
  pos: string;
  place: number;
  subbedIn: boolean;
  subbedOut: boolean;
}

export interface TeamRosterSide {
  teamName: string;
  logo: string;
  formation: string;
  starters: RosterPlayer[];
  subs: RosterPlayer[];
}

export interface StandingRow {
  rank: number;
  teamName: string;
  logo: string;
  played: string;
  won: string;
  drawn: string;
  lost: string;
  gd: string;
  points: string;
}

export interface MatchDetailData {
  eventId: string;
  league: string;
  venue: {
    name: string;
    city: string;
    country: string;
    attendance: number | null;
  };
  referee: string;
  goals: MatchGoalEvent[];
  stats: MatchStatRow[];
  rosters: {
    home: TeamRosterSide | null;
    away: TeamRosterSide | null;
  };
  standings: StandingRow[];
}

interface MatchDetailsPanelProps {
  detail: MatchDetailData | null;
  loading: boolean;
  homeName: string;
  awayName: string;
  homeLogo: string;
  awayLogo: string;
}

type DetailTab = 'stats' | 'lineups' | 'standings';

function splitFormationRows(starters: RosterPlayer[], formation: string): RosterPlayer[][] {
  if (starters.length === 0) return [];
  const parsed = formation
    .split('-')
    .map((n) => Number.parseInt(n.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  const sum = parsed.reduce((acc, n) => acc + n, 0);
  const counts =
    sum === starters.length - 1
      ? [1, ...parsed]
      : sum === starters.length
        ? parsed
        : starters.length === 11
          ? [1, 4, 3, 3]
          : [1, Math.max(1, starters.length - 1)];

  const rows: RosterPlayer[][] = [];
  let cursor = 0;
  for (const count of counts) {
    if (cursor >= starters.length) break;
    rows.push(starters.slice(cursor, cursor + count));
    cursor += count;
  }
  if (cursor < starters.length) {
    rows[rows.length - 1] = [...(rows[rows.length - 1] || []), ...starters.slice(cursor)];
  }
  return rows;
}

function shortSurname(full: string): string {
  const clean = full.trim();
  if (!clean) return '';
  const parts = clean.split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : clean;
}

function teamNamesMatch(a: string, b: string): boolean {
  const na = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nb = b.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

export const MatchDetailsPanel: React.FC<MatchDetailsPanelProps> = ({
  detail,
  loading,
  homeName,
  awayName,
  homeLogo,
  awayLogo,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [tab, setTab] = useState<DetailTab>('stats');

  const possessionStat = useMemo(
    () => detail?.stats.find((s) => s.key === 'possessionPct') ?? null,
    [detail]
  );

  const otherStats = useMemo(
    () => (detail?.stats || []).filter((s) => s.key !== 'possessionPct'),
    [detail]
  );

  const homeRows = useMemo(
    () =>
      detail?.rosters.home
        ? splitFormationRows(detail.rosters.home.starters, detail.rosters.home.formation)
        : [],
    [detail]
  );

  const awayRows = useMemo(
    () =>
      detail?.rosters.away
        ? splitFormationRows(detail.rosters.away.starters, detail.rosters.away.formation).reverse()
        : [],
    [detail]
  );

  const hasLineups = homeRows.length > 0 || awayRows.length > 0;
  const hasStandings = (detail?.standings.length || 0) > 0;

  const possessionSplit = useMemo(() => {
    if (!possessionStat) return null;
    const total = possessionStat.homeNum + possessionStat.awayNum;
    const rawHomePct = total > 0 ? (possessionStat.homeNum / total) * 100 : 50;
    const homeWidth = Math.max(8, Math.min(92, rawHomePct));
    // Whichever team has more possession gets orange; when equal (50/50), left (home) gets orange
    const homeIsOrange = possessionStat.homeNum >= possessionStat.awayNum;
    return { homeWidth, homeIsOrange };
  }, [possessionStat]);

  return (
    <div className="surface-card rounded-[18px] p-4 sm:p-5">
      {/* Collapsible Header Bar (open by default) */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-3 text-left group cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]">
            Match Details
          </span>
          {detail?.league && (
            <>
              <span className="h-3 w-px bg-[var(--border-hairline)] shrink-0" aria-hidden="true" />
              <span className="text-[11.5px] text-[var(--text-muted)] truncate">
                {detail.league}
              </span>
            </>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0 transition-transform duration-200 ${
            expanded ? 'rotate-180' : 'rotate-0'
          }`}
        />
      </button>

      {expanded && (
        <div className="mt-3.5 space-y-4">
          {/* Minimalist Frosted Tabs */}
          <div className="grid grid-cols-3 gap-0.5 p-1 rounded-[12px] frost-tab-track">
            {([
              { id: 'stats', label: 'Stats' },
              { id: 'lineups', label: 'Lineups' },
              { id: 'standings', label: 'Standings' },
            ] as const).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-snow-frost={active ? 'tab' : undefined}
                  onClick={() => setTab(item.id)}
                  className={`h-8 rounded-[8px] text-xs whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'frost-tab-active'
                      : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {loading && !detail ? (
            <div className="py-10 flex items-center justify-center">
              <ArcSpinner size={22} className="text-[#EA580C]" />
            </div>
          ) : tab === 'stats' ? (
            <div className="space-y-4">
              {possessionStat && possessionSplit && (
                <div className="rounded-[14px] bg-[var(--bg-subtle)] px-3.5 py-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span
                      className={`font-semibold ${
                        possessionSplit.homeIsOrange
                          ? 'text-[#FF7A33]'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {possessionStat.home}
                    </span>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      Possession
                    </span>
                    <span
                      className={`font-semibold ${
                        !possessionSplit.homeIsOrange
                          ? 'text-[#FF7A33]'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {possessionStat.away}
                    </span>
                  </div>

                  {/* Brilliant taller possession progression bar with lower corner radius & dynamic orange leader */}
                  <div className="h-3 w-full rounded-[5px] overflow-hidden bg-black/25 dark:bg-white/[0.06] p-[1.5px] flex gap-[2px]">
                    <div
                      className={`relative h-full rounded-[3.5px] overflow-hidden transition-all duration-300 ${
                        possessionSplit.homeIsOrange
                          ? 'bg-gradient-to-r from-[#FF9240] via-[#F96B22] to-[#EA580C] shadow-[inset_0_1px_0_rgba(255,232,210,0.52)]'
                          : 'bg-gradient-to-r from-zinc-400/45 to-zinc-300/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]'
                      }`}
                      style={{ width: `${possessionSplit.homeWidth}%` }}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-[45%] bg-gradient-to-b from-white/25 to-transparent"
                      />
                    </div>
                    <div
                      className={`relative h-full flex-1 rounded-[3.5px] overflow-hidden transition-all duration-300 ${
                        !possessionSplit.homeIsOrange
                          ? 'bg-gradient-to-r from-[#EA580C] via-[#F96B22] to-[#FF9240] shadow-[inset_0_1px_0_rgba(255,232,210,0.52)]'
                          : 'bg-gradient-to-r from-zinc-300/30 to-zinc-400/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-[45%] bg-gradient-to-b from-white/25 to-transparent"
                      />
                    </div>
                  </div>
                </div>
              )}

              {otherStats.length > 0 ? (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {otherStats.map((row) => (
                    <div
                      key={row.key}
                      className="grid grid-cols-[58px_1fr_58px] items-center py-2.5 text-xs tabular-nums"
                    >
                      <span className="text-left text-[var(--text-primary)] font-medium">
                        {row.home}
                      </span>
                      <span className="text-center text-[11.5px] text-[var(--text-muted)] truncate">
                        {row.label}
                      </span>
                      <span className="text-right text-[var(--text-primary)] font-medium">
                        {row.away}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                  Live match stats appear once kickoff begins.
                </p>
              )}

              {/* Minimalist Match Info Strip */}
              {(detail?.venue.name || detail?.referee) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {detail?.venue.name && (
                    <div className="rounded-[13px] bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-center gap-2.5 min-w-0">
                      <MapPin className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10.5px] text-[var(--text-muted)]">Venue</p>
                        <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {detail.venue.name}
                          {detail.venue.city ? `, ${detail.venue.city}` : ''}
                        </p>
                      </div>
                    </div>
                  )}
                  {(detail?.referee || detail?.venue.attendance) && (
                    <div className="rounded-[13px] bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-center gap-2.5 min-w-0">
                      {detail.referee ? (
                        <Shield className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      ) : (
                        <Users className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-[10.5px] text-[var(--text-muted)]">
                          {detail.referee ? 'Referee' : 'Attendance'}
                        </p>
                        <p className="text-xs font-medium text-[var(--text-primary)] truncate tabular-nums">
                          {detail.referee || detail.venue.attendance?.toLocaleString()}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : tab === 'lineups' ? (
            hasLineups ? (
              <div className="space-y-4">
                {/* Formation Header */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    {homeLogo && (
                      <img
                        src={homeLogo}
                        alt={homeName}
                        referrerPolicy="no-referrer"
                        className="w-5 h-5 object-contain shrink-0"
                      />
                    )}
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {homeName}
                    </span>
                    {detail?.rosters.home?.formation && (
                      <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)] text-[10.5px] font-semibold tabular-nums shrink-0">
                        {detail.rosters.home.formation}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    {detail?.rosters.away?.formation && (
                      <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)] text-[10.5px] font-semibold tabular-nums shrink-0">
                        {detail.rosters.away.formation}
                      </span>
                    )}
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {awayName}
                    </span>
                    {awayLogo && (
                      <img
                        src={awayLogo}
                        alt={awayName}
                        referrerPolicy="no-referrer"
                        className="w-5 h-5 object-contain shrink-0"
                      />
                    )}
                  </div>
                </div>

                {/* Minimalist Matte Tactical Pitch */}
                <div className="relative rounded-[16px] bg-[#0D1612] border border-white/[0.08] overflow-hidden px-3 py-4">
                  {/* Crisp Pitch Markings */}
                  <div className="pointer-events-none absolute inset-3 border border-white/[0.08] rounded-[10px]" />
                  <div className="pointer-events-none absolute left-3 right-3 top-1/2 h-px bg-white/[0.09]" />
                  <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 rounded-full border border-white/[0.08]" />
                  <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 w-32 h-11 border-b border-x border-white/[0.08] rounded-b-lg" />
                  <div className="pointer-events-none absolute left-1/2 bottom-3 -translate-x-1/2 w-32 h-11 border-t border-x border-white/[0.08] rounded-t-lg" />

                  <div className="relative z-10 flex flex-col gap-5">
                    {/* Home Half */}
                    <div className="space-y-3.5 py-1">
                      {homeRows.map((row, rIdx) => (
                        <div key={`h-${rIdx}`} className="flex items-center justify-around gap-1">
                          {row.map((p, pIdx) => (
                            <div
                              key={`hp-${rIdx}-${pIdx}-${p.jersey}`}
                              className="flex flex-col items-center gap-1 min-w-0 max-w-[68px]"
                            >
                              <span className="w-7 h-7 rounded-full bg-[#EA580C] text-white text-[11px] font-bold tabular-nums flex items-center justify-center shadow-sm">
                                {p.jersey || '·'}
                              </span>
                              <span className="text-[9.5px] font-medium text-white/85 truncate max-w-full leading-tight">
                                {shortSurname(p.name)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>

                    {/* Away Half */}
                    <div className="space-y-3.5 py-1">
                      {awayRows.map((row, rIdx) => (
                        <div key={`a-${rIdx}`} className="flex items-center justify-around gap-1">
                          {row.map((p, pIdx) => (
                            <div
                              key={`ap-${rIdx}-${pIdx}-${p.jersey}`}
                              className="flex flex-col items-center gap-1 min-w-0 max-w-[68px]"
                            >
                              <span className="w-7 h-7 rounded-full bg-zinc-200 text-zinc-950 text-[11px] font-bold tabular-nums flex items-center justify-center shadow-sm">
                                {p.jersey || '·'}
                              </span>
                              <span className="text-[9.5px] font-medium text-white/85 truncate max-w-full leading-tight">
                                {shortSurname(p.name)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Compact Substitutes */}
                {((detail?.rosters.home?.subs.length || 0) > 0 ||
                  (detail?.rosters.away?.subs.length || 0) > 0) && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {([detail?.rosters.home, detail?.rosters.away] as const).map((side, sIdx) => (
                      <div key={sIdx} className="space-y-1.5 min-w-0">
                        <p className="text-[10.5px] font-medium text-[var(--text-muted)] px-1 truncate">
                          {side?.teamName || (sIdx === 0 ? homeName : awayName)} Bench
                        </p>
                        <div className="space-y-1">
                          {(side?.subs || []).slice(0, 9).map((p, i) => (
                            <div
                              key={`sub-${sIdx}-${i}-${p.jersey}`}
                              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] text-[11px]"
                            >
                              <span className="w-5 text-[var(--text-muted)] tabular-nums shrink-0">
                                {p.jersey}
                              </span>
                              <span className="text-[var(--text-primary)] truncate flex-1">
                                {p.name}
                              </span>
                              {p.subbedIn && (
                                <span className="text-[9.5px] font-semibold text-[#FF7A33] shrink-0">
                                  IN
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                Lineups are published shortly before kickoff.
              </p>
            )
          ) : hasStandings ? (
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="text-[10.5px] text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
                    <th className="py-2 pl-2 pr-1 text-left font-medium w-7">#</th>
                    <th className="py-2 px-1 text-left font-medium">Team</th>
                    <th className="py-2 px-1.5 text-center font-medium">P</th>
                    <th className="py-2 px-1.5 text-center font-medium hidden sm:table-cell">W</th>
                    <th className="py-2 px-1.5 text-center font-medium hidden sm:table-cell">D</th>
                    <th className="py-2 px-1.5 text-center font-medium hidden sm:table-cell">L</th>
                    <th className="py-2 px-1.5 text-center font-medium">GD</th>
                    <th className="py-2 pl-1.5 pr-2 text-right font-semibold">PTS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]/60">
                  {(detail?.standings || []).map((row) => {
                    const isPlaying =
                      teamNamesMatch(row.teamName, homeName) ||
                      teamNamesMatch(row.teamName, awayName);
                    return (
                      <tr
                        key={`${row.rank}-${row.teamName}`}
                        className={
                          isPlaying
                            ? 'bg-white/[0.06] dark:bg-white/[0.06]'
                            : 'hover:bg-[var(--bg-subtle)]/50 transition-colors'
                        }
                      >
                        <td
                          className={`py-2 pl-2 pr-1 font-semibold ${
                            isPlaying ? 'text-[#FF7A33]' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {row.rank}
                        </td>
                        <td className="py-2 px-1">
                          <div className="flex items-center gap-2 min-w-0">
                            {row.logo && (
                              <img
                                src={row.logo}
                                alt={row.teamName}
                                referrerPolicy="no-referrer"
                                className="w-4 h-4 object-contain shrink-0"
                              />
                            )}
                            <span
                              className={`truncate ${
                                isPlaying
                                  ? 'text-[var(--text-primary)] font-semibold'
                                  : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {row.teamName}
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-1.5 text-center text-[var(--text-muted)]">
                          {row.played}
                        </td>
                        <td className="py-2 px-1.5 text-center text-[var(--text-muted)] hidden sm:table-cell">
                          {row.won}
                        </td>
                        <td className="py-2 px-1.5 text-center text-[var(--text-muted)] hidden sm:table-cell">
                          {row.drawn}
                        </td>
                        <td className="py-2 px-1.5 text-center text-[var(--text-muted)] hidden sm:table-cell">
                          {row.lost}
                        </td>
                        <td className="py-2 px-1.5 text-center text-[var(--text-muted)]">
                          {row.gd}
                        </td>
                        <td
                          className={`py-2 pl-1.5 pr-2 text-right font-bold ${
                            isPlaying ? 'text-[#FF7A33]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {row.points}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              League standings are not available for this competition.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
