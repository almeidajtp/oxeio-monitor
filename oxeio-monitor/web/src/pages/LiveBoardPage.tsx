import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getTopUsage } from '../api/activity';
import { listAlerts } from '../api/alerts';
import { getLiveBoard, getTeamPulse, getTeamTrend, type TrendDay } from '../api/dashboard';
import { usePolling, type ApiResult } from '../api/useApi';
import { useAuth } from '../auth/AuthContext';
import { Card } from '../components/Card';
import { Button, Page } from '../components/Page';
import { Empty, ErrorBox, Loading } from '../components/States';
import { Tabs } from '../components/Tabs';
import { dhakaHourNow, formatDate, formatDateShort, formatDuration, formatTime, weekdayOf } from '../lib/format';
import { DayPulse } from './live/DayPulse';
import { TopApps } from './live/TopApps';
import { StatusStrip } from './live/TeamBars';
import { TeamTable } from './live/TeamTable';
import { FewestHours, MonthCard, TopPerformers, WeekBars } from './live/WeekAndMonth';
import { isWorking } from './live/onTheClock';
import { dayDuty } from './live/roster';

// লাইভ অবস্থা ১৫ সেকেন্ডে; ভারী চার্ট/রিপোর্ট দুই মিনিটে। ছবি এখানে আনা হয় না।
const BOARD_REFRESH_MS = 15_000;
const CHART_REFRESH_MS = 120_000;
const LEADER_WINDOWS = [{ id: '30d', label: '30 dias' }, { id: 'all', label: 'Todo o período' }] as const;

export function LiveBoardPage() {
  const { user } = useAuth();
  const canViewBoard = user?.role === 'owner' || user?.role === 'manager';
  const isOwner = user?.role === 'owner';
  // ভূমিকার শর্ত একই থাকে; অনুমতি না থাকলে কোনো protected endpoint-এ কল নয়।
  const board = usePolling((signal) => canViewBoard ? getLiveBoard(signal) : Promise.resolve(null), BOARD_REFRESH_MS, [canViewBoard]);
  const pulse = usePolling((signal) => canViewBoard ? getTeamPulse(signal) : Promise.resolve(null), CHART_REFRESH_MS, [canViewBoard]);
  const trend = usePolling((signal) => canViewBoard ? getTeamTrend(signal) : Promise.resolve(null), CHART_REFRESH_MS, [canViewBoard]);
  const workDate = board.data?.workDate;
  const apps = usePolling((signal) => canViewBoard && workDate ? getTopUsage({ from: workDate, to: workDate, limit: 6 }, signal) : Promise.resolve(null), CHART_REFRESH_MS, [canViewBoard, workDate]);
  const alerts = usePolling((signal) => isOwner ? listAlerts({ limit: 3 }, signal) : Promise.resolve(null), CHART_REFRESH_MS, [isOwner]);
  const [leaderWindow, setLeaderWindow] = useState<'30d' | 'all'>('30d');
  const cards = board.data?.cards ?? [];
  const active = cards.filter((card) => isWorking(card.status)).length;
  const idle = cards.filter((card) => card.status === 'idle').length;
  const offline = cards.filter((card) => card.status === 'offline').length;
  const todaySec = cards.reduce((sum, card) => sum + card.todayWorkedSec, 0);
  const worked = cards.filter((card) => card.todayWorkedSec > 0).length;
  const finished = cards.reduce((sum, card) => sum + card.designsFinished, 0);
  const hasDesigners = cards.some((card) => card.staffType === 'designer');
  const month = trend.data?.month;
  const observed = month?.trackedFrom != null;
  const withTarget = cards.filter((card) => dayDuty(card) === 'target').length;
  const targets = cards.filter((card) => card.dailyTargetSec > 0);
  const dailyTarget = targets.length && targets.every((card) => card.dailyTargetSec === targets[0].dailyTargetSec) ? targets[0].dailyTargetSec : null;
  const yesterday = trend.data?.days.at(-2);
  const delta = yesterday?.tracked ? yesterday.expectedStaff === 0 ? 'Ontem foi folga' : Math.abs(todaySec - yesterday.workedSec) < 300 ? 'Quase igual a ontem' : `${todaySec > yesterday.workedSec ? '▲' : '▼'} ${formatDuration(Math.abs(todaySec - yesterday.workedSec))} vs. ontem` : null;
  const refresh = () => { board.reload(); pulse.reload(); trend.reload(); apps.reload(); if (isOwner) alerts.reload(); };

  let content: ReactNode;
  if (!canViewBoard) content = <Empty title="Você não tem acesso" hint="Este painel está disponível para administradores e gestores." />;
  else if (!board.data && board.loading) content = <Loading label="Carregando o painel…" />;
  else if (!board.data) content = <ErrorBox error={board.error} retry={board.reload} />;
  else if (!cards.length) content = <Empty title="Ninguém no painel ainda" hint="Cadastre a equipe e instale o agente. O primeiro sinal de cada colaborador o traz para o painel." />;
  else content = <>
    {board.error && <p role="status" className="rounded-lg border border-brand/30 bg-brand-bg px-4 py-3 text-sm text-brand-ink">Não foi possível atualizar — exibindo o último retrato bem-sucedido das {formatTime(board.updatedAt?.toISOString() ?? null)}.</p>}
    <div className="studio-stats">
      <StudioStat label="Trabalhando agora" value={active} unit={`/ ${cards.length}`} note={<>{idle} ocioso{idle === 1 ? '' : 's'} · {offline} offline<br />{cards.length - withTarget} de folga / sem meta hoje</>} />
      <StudioStat label="Horas hoje" value={formatDuration(todaySec)} note={<>{worked} {worked === 1 ? 'colaborador' : 'colaboradores'} com tempo registrado{delta && <><br />{delta}{trend.error && ' · última atualização'}</>}</>} />
      <StudioStat label="Média hoje" value={worked ? formatDuration(todaySec / worked) : '—'} note={<>Entre {worked} {worked === 1 ? 'colaborador' : 'colaboradores'} com tempo<br />{dailyTarget ? `Meta diária de ${formatDuration(dailyTarget)}` : 'Metas individuais exibidas abaixo'}</>} />
      {hasDesigners && <StudioStat label="Designs concluídos" value={finished} note="Marcados como concluídos hoje" />}
      <StudioStat label={!observed ? 'Ritmo mensal' : month!.paceSec < 0 ? 'Abaixo do ritmo mensal' : 'Acima do ritmo mensal'} value={observed ? formatDuration(Math.abs(month!.paceSec)) : '—'} tone={observed ? month!.paceSec < 0 ? 'warning' : 'ok' : undefined} note={trend.error ? 'Falha ao atualizar · exibindo a última atualização' : observed ? <>Contabilizado desde {formatDate(month!.trackedFrom!)}{month!.notObservedStaff > 0 && ` · ${month!.notObservedStaff} ainda não ${month!.notObservedStaff === 1 ? 'contabilizado' : 'contabilizados'}`}</> : 'Nenhum dia concluído contabilizado ainda'} />
      {isOwner && <StudioStat label="Alertas abertos" value={alerts.data?.openCount ?? '—'} tone={alerts.data?.openCount ? 'warning' : undefined} note={<Link to="/alerts" className="underline underline-offset-4">{alerts.error ? 'Falha ao atualizar · ver alertas ↗' : alerts.data?.rows[0]?.title ?? 'Ver alertas ↗'}</Link>} />}
    </div>
    <div className="studio-overview">
      <Card title="Ritmo do dia" hint="Horas da equipe por hora · horário de Brasília" padded={false}><DataPanel result={pulse}>{pulse.data && <DayPulse hours={pulse.data.hours} currentHour={dhakaHourNow()} />}</DataPanel></Card>
      <Card title="Equipe agora" hint="Status do agente na última atualização" padded={false}>
        <StatusStrip cards={cards} />
        <p className="studio-connection-note">Offline indica a conexão do agente, não se a pessoa trabalhou.</p>
      </Card>
      <Card title="Horas · Últimos 7 dias" hint="Linha contínua = meta habitual · barras tracejadas = sem registro" padded={false}><DataPanel result={trend}>{trend.data && <WeekBars days={trend.data.days} />}</DataPanel></Card>
    </div>
    <div className="studio-detail-grid">
      <Card title="Resumo da equipe" hint={withTarget ? 'Horas, metas e progresso de designs de hoje · mais adiantados primeiro' : 'Folga · horas registradas ainda contam'} actions={<Link className="tap text-xs underline underline-offset-4" to="/worklog">Ver registro de trabalho ↗</Link>} padded={false}>
        <TeamTable cards={cards} />
      </Card>
      <div className="studio-detail-side">
        {hasDesigners && <Card title="Designs concluídos · Últimos 7 dias" hint="Equipe inteira · hoje ainda está em andamento" padded={false}><DataPanel result={trend}>{trend.data && <StudioWeek days={trend.data.days} metric="designs" />}</DataPanel></Card>}
        <Card title="Para onde foi o dia" hint="Equipe inteira · apenas tempo contabilizado em apps" padded={false}><DataPanel result={apps}>{apps.data && <TopApps usage={apps.data.apps} />}</DataPanel></Card>
        <Card title="Menos horas" hint={trend.data ? `Menos tempo contabilizado nos últimos ${trend.data.laggardDays} dias` : 'Menos tempo contabilizado recentemente'} padded={false}><DataPanel result={trend}>{trend.data && <FewestHours people={trend.data.laggards} days={trend.data.laggardDays} />}</DataPanel></Card>
      </div>
    </div>
    <div className="studio-pair">
      <Card title="Destaques" hint={leaderWindow === '30d' ? 'Mais horas contabilizadas nos últimos 30 dias' : 'Mais horas contabilizadas em todo o período'} padded={false} actions={<Tabs items={LEADER_WINDOWS} active={leaderWindow} onChange={setLeaderWindow} label="Período dos destaques" />}><DataPanel result={trend}>{trend.data && <TopPerformers leaders={leaderWindow === '30d' ? trend.data.leaders30 : trend.data.leaders} />}</DataPanel></Card>
      <Card title="Este mês" hint="Contabilizado em relação à meta da equipe" padded={false}><DataPanel result={trend}>{month && <MonthCard month={month} />}</DataPanel></Card>
    </div>

  </>;

  return <Page><div className="studio-board">
    <div className="studio-board-head">
      <div><h1>Sua equipe, num relance.</h1><p>{workDate ? `${formatDate(workDate)} · horário de Brasília` : 'Painel ao vivo · horário de Brasília'}</p></div>
      {canViewBoard && <div className="studio-actions"><span className="studio-updated"><strong className={board.error ? 'text-idle-ink' : 'text-ok'}>{board.error ? 'DESATUALIZADO' : board.paused ? 'PAUSADO' : board.data ? 'AO VIVO' : 'CONECTANDO'}</strong>{board.updatedAt && ` · Atualizado às ${formatTime(board.updatedAt.toISOString())}`}</span><Link className="tap text-xs underline underline-offset-4" to="/reports">Relatórios ↗</Link><Button onClick={refresh} disabled={board.loading}>{board.loading ? 'Atualizando…' : 'Atualizar'}</Button><Link className="tap rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] text-ink" to="/worklog">Abrir registro de trabalho ↗</Link></div>}
    </div>
    {content}
    <footer className="studio-footer"><span>{board.error ? 'Falha ao atualizar' : board.paused ? 'Atualizações pausadas' : board.loading ? 'Atualizando retrato…' : 'Atualiza a cada 15 segundos'}{board.updatedAt && ` · Última atualização às ${formatTime(board.updatedAt.toISOString())}`}</span>{canViewBoard && <Link to="/reports" className="underline underline-offset-4">Abrir relatórios ↗</Link>}</footer>
  </div></Page>;
}

function StudioStat({ label, value, unit, note, tone }: { label: string; value: ReactNode; unit?: string; note: ReactNode; tone?: 'warning' | 'ok' }) {
  return <div className="studio-stat"><p className="studio-stat-label">{label}</p><div className={`studio-stat-value${tone === 'warning' ? ' text-idle-ink' : tone === 'ok' ? ' text-ok' : ''}`}>{value}{unit && <small>{unit}</small>}</div><p className="studio-stat-note">{note}</p></div>;
}

// প্রতিটা স্বাধীন ডেটা-উৎসের ব্যর্থতা দেখায়; পুরোনো সফল উত্তর মুছে দেয় না।
function DataPanel({ result, children }: { result: Pick<ApiResult<unknown>, 'data' | 'error' | 'reload'>; children: ReactNode }) {
  if (!result.data) return <div className="p-5">{result.error ? <ErrorBox error={result.error} retry={result.reload} /> : <Loading label="Carregando resumo…" />}</div>;
  return <>{result.error && <p role="status" className="px-5 pb-3 text-xs text-idle-ink">Não foi possível atualizar este resumo. Exibindo a última atualização bem-sucedida. <button type="button" onClick={result.reload} className="tap underline">Tentar novamente</button></p>}{children}</>;
}

function StudioWeek({ days, metric }: { days: TrendDay[]; metric: 'designs' | 'hours' }) {
  const [selected, setSelected] = useState<string | null>(null);
  const valueOf = (day: TrendDay) => metric === 'designs' ? day.designsFinished : day.workedSec;
  const labelOf = (day: TrendDay) => metric === 'designs' ? `${day.designsFinished}` : formatDuration(day.workedSec);
  const peak = Math.max(...days.filter((day) => day.tracked).map(valueOf), 1);
  const shown = days.find((day) => day.date === selected);
  if (!days.length) return <p className="p-5 text-sm text-ink-2">Ainda não há histórico diário.</p>;
  const tracked = days.filter((day) => day.tracked);
  return <div className="studio-chart">
    <div className="studio-chart-columns" aria-label={metric === 'designs' ? 'Designs concluídos por dia' : 'Horas ativas por dia'}>
      {days.map((day) => <button type="button" key={day.date} className="studio-chart-day" onMouseEnter={() => setSelected(day.date)} onFocus={() => setSelected(day.date)} onClick={() => setSelected(day.date)} aria-label={`${formatDate(day.date)}: ${day.tracked ? `${labelOf(day)} ${metric === 'designs' ? 'designs concluídos' : 'de tempo ativo'}${day.expectedStaff === 0 ? ', folga' : ''}` : 'ainda sem registro'}`}>
        <span className="studio-chart-value">{day.tracked ? labelOf(day) : '—'}</span>
        <span className={`studio-chart-bar${day.tracked ? '' : ' is-untracked'}`} style={{ height: day.tracked ? `${Math.max(2, valueOf(day) / peak * 135)}px` : '35px' }} />
      </button>)}
    </div>
    <div className="studio-chart-dates" aria-hidden>{days.map((day) => <span key={day.date}>{weekdayOf(day.date).slice(0, 3)}<br />{Number(day.date.slice(-2))}</span>)}</div>
    <p className="studio-chart-total"><strong>{tracked.length ? tracked.reduce((sum, day) => sum + day.designsFinished, 0) : '—'}</strong> designs concluídos · {tracked.length} de {days.length} dias registrados</p>
    <p className="studio-chart-note" aria-live="polite">{shown ? `${formatDateShort(shown.date)} · ${shown.tracked ? `${labelOf(shown)} ${metric === 'designs' ? 'concluídos' : 'ativo'}${shown.expectedStaff === 0 ? ' · folga' : ''}` : 'ainda sem registro'}` : 'Hoje ainda está em andamento. Barras tracejadas indicam dias ainda sem registro.'}</p>
  </div>;
}