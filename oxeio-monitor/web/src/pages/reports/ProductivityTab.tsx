import {
  getProductivityReport,
  type ProductivityEmployeeRow,
  type ProductivityItem,
} from '../../api/reports';
import { useApi } from '../../api/useApi';
import { Card, Stat, StatRow } from '../../components/Card';
import { Hours } from '../../components/Duration';
import { ProgressBar } from '../../components/ProgressRing';
import { Caveat, Empty, ErrorBox, Loading } from '../../components/States';
import { PersonCell, Table, type Column } from '../../components/Table';
import { formatPct } from '../../lib/format';
import { CATEGORY_LABEL, MetaNote, Pill } from './shared';

/**
 * F04 — অ্যাপ/সাইট ভিত্তিক productivity রিপোর্ট।
 *
 * ⚠️ **নাম-সংঘাত**: `activity.ts`-এর `DailyProductivityReport` (D07) আলাদা
 *    জিনিস — ওটা দিনে-দিনে স্কোর, এটা কোন অ্যাপ/সাইটে কত সময়।
 *
 * ⭐ যা দেখানো হয় তা হলো ব্রাউজারের **ডোমেইন** (`github.com`), ফুল URL নয়
 *    — সার্ভার ফুল URL রাখেই না (ADR-013), আর উইন্ডো-টাইটেলও কখনো আসে না।
 *    এই পর্দায় নতুন কোনো "বিস্তারিত" কলাম যোগ করার আগে ওই নিয়মটা মনে রাখুন।
 */
export function ProductivityTab({
  from,
  to,
  employeeId,
  limit,
}: {
  from: string;
  to: string;
  employeeId: number | null;
  /** টপ কতটা অ্যাপ/সাইট — সার্ভারে সর্বোচ্চ ২০০ */
  limit: number;
}) {
  const { data, error, loading, reload } = useApi(
    (signal) =>
      getProductivityReport(
        { from, to, employeeId: employeeId ?? undefined, limit },
        signal,
      ),
    [from, to, employeeId, limit],
  );

  if (loading && !data) return <Loading label="Carregando uso de apps e sites…" />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!data || (data.top.length === 0 && data.byEmployee.length === 0)) {
    return (
      <Empty
        title="Nenhum uso de apps ou sites neste período"
        hint="Enquanto o agente está rodando, o tempo de trabalho é coletado automaticamente. Em um escritório novo, é normal esta página ficar vazia nos primeiros dias."
      />
    );
  }

  const topColumns: Column<ProductivityItem>[] = [
    {
      key: 'name',
      header: 'App / site',
      render: (item) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-ink">
            {item.displayName ?? item.key}
          </div>
          {/* নিয়মে দেওয়া নাম থাকলে আসল কী-টাও দেখানো হয়, নইলে মেলানো যেত না */}
          {item.displayName && item.displayName !== item.key && (
            <div className="num truncate text-[11px] text-ink-3">{item.key}</div>
          )}
        </div>
      ),
    },
    {
      key: 'kind',
      header: 'Tipo',
      render: (item) => (
        <Pill muted>{item.kind === 'site' ? 'Site' : 'App'}</Pill>
      ),
    },
    {
      key: 'category',
      header: 'Categoria',
      render: (item) => (
        <Pill muted={item.category === 'uncategorized'}>
          {CATEGORY_LABEL[item.category]}
        </Pill>
      ),
    },
    {
      key: 'hours',
      header: 'Tempo',
      align: 'right',
      render: (item) => <Hours hours={item.hours} />,
    },
    {
      key: 'share',
      header: 'Participação',
      align: 'right',
      className: 'w-32',
      render: (item) => (
        <div className="flex items-center justify-end gap-2">
          <ProgressBar
            value={item.sharePct}
            max={100}
            className="w-16"
            ariaLabel="Participação"
          />
          <span className="num w-11 text-right text-ink-2">
            {formatPct(item.sharePct)}
          </span>
        </div>
      ),
    },
  ];

  const employeeColumns: Column<ProductivityEmployeeRow>[] = [
    {
      key: 'person',
      header: 'Colaborador',
      render: (row) => (
        <PersonCell fullName={row.fullName} empCode={row.empCode} />
      ),
    },
    {
      key: 'productive',
      header: 'Produtivo',
      align: 'right',
      render: (row) => (
        <Hours hours={row.productiveHours} className="font-semibold" />
      ),
    },
    {
      key: 'neutral',
      header: 'Neutro',
      align: 'right',
      render: (row) => <Hours hours={row.neutralHours} />,
    },
    {
      key: 'unproductive',
      header: 'Improdutivo',
      align: 'right',
      render: (row) => <Hours hours={row.unproductiveHours} />,
    },
    {
      // ⚠️ ধূসর — এগুলো এখনো কোনো নিয়মে পড়েনি, খারাপ কিছু নয়
      key: 'uncategorized',
      header: 'Sem categoria',
      align: 'right',
      render: (row) => <Hours hours={row.uncategorizedHours} tone="muted" />,
    },
    {
      key: 'tracked',
      header: 'Total monitorado',
      align: 'right',
      render: (row) => <Hours hours={row.trackedHours} tone="muted" />,
    },
    {
      key: 'share',
      header: '% produtivo',
      align: 'right',
      className: 'w-32',
      render: (row) => (
        <div className="flex items-center justify-end gap-2">
          <ProgressBar
            value={row.productiveSharePct}
            max={100}
            className="w-16"
            ariaLabel="Percentual produtivo"
          />
          <span className="num w-11 text-right">
            {formatPct(row.productiveSharePct)}
          </span>
        </div>
      ),
    },
  ];

  return (
    <>
      <StatRow>
        <Stat label="Total monitorado" value={<Hours hours={data.totalTrackedHours} />} />
        <Stat
          label="Sem categoria"
          value={<Hours hours={data.uncategorizedHours} />}
          tone="muted"
        />
        <Stat
          label="% sem categoria"
          value={formatPct(
            data.totalTrackedHours > 0
              ? (data.uncategorizedHours / data.totalTrackedHours) * 100
              : null,
          )}
          tone="muted"
        />
      </StatRow>

      <div className="mt-4 space-y-4">
        <Card
          title="Principais apps e sites"
          hint="Sites mostram só o domínio — o endereço completo nunca é armazenado"
          padded={false}
        >
          {data.top.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-ink-3">
              Nenhum app ou site foi registrado neste período.
            </p>
          ) : (
            <Table
              columns={topColumns}
              rows={data.top}
              // ⚠️ একই নামের অ্যাপ ও সাইট থাকতে পারে, তাই kind-ও কী-তে
              rowKey={(item) => `${item.kind}-${item.key}`}
            />
          )}
        </Card>

        <Card title="Por colaborador" padded={false}>
          {data.byEmployee.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-ink-3">
              Nenhum uso foi registrado para ninguém neste período.
            </p>
          ) : (
            <Table
              columns={employeeColumns}
              rows={data.byEmployee}
              rowKey={(row) => String(row.employeeId)}
            />
          )}
        </Card>
      </div>

      {/*
        ⚠️ এই বাক্যটা বাদ দেওয়া যাবে না। "উৎপাদনশীল অংশ"-এর হরে অচিহ্নিত
           সময়ও আছে, তাই নতুন ক্যাটাগরি-নিয়ম যোগ হতে হতে সংখ্যাটা নিজে
           থেকেই বাড়ে। না বললে কেউ ভাবত মানুষটার কাজ বদলেছে — আসলে শুধু
           নিয়মের তালিকা বেড়েছে। আর `daily_summary`-র শতাংশের সাথেও এটা
           হুবহু মিলবে না, সেটা ভুল নয়।
      */}
      <Caveat>
        % produtivo = tempo produtivo ÷ tempo total monitorado, e o denominador
        inclui também o tempo sem categoria. Quanto mais regras de categoria
        existirem, mais esse número sobe — por isso não estranhe se ele não
        bater exatamente com a pontuação diária do painel.
      </Caveat>

      <MetaNote meta={data.meta} />
    </>
  );
}
