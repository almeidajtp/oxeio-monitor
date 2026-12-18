import { useState } from 'react';

import {
  createWorkPolicy,
  deactivateWorkPolicy,
  listWorkPolicies,
  reactivateWorkPolicy,
  updateWorkPolicy,
  type WorkPolicyBody,
  type WorkPolicyView,
} from '../../api/admin';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/AuthContext';
import { Card } from '../../components/Card';
import { Button } from '../../components/Page';
import { Empty, ErrorBox, Loading } from '../../components/States';
import { Table, type Column } from '../../components/Table';
import { formatDuration } from '../../lib/format';
import { HolidaysSection } from './HolidaysSection';
import {
  Chip,
  ConfirmDialog,
  FormGrid,
  FullWidth,
  MiniButton,
  Modal,
  Notice,
  RowActions,
  SelectField,
  ServerError,
  TextField,
  useMutation,
} from './ui';

/**
 * work policy ও ছুটি — দুটো একসাথে, কারণ এরা একই প্রশ্নের উত্তর দেয়:
 * **এই মাসে কতটা কাজ প্রত্যাশিত?**
 *
 * ⚠️ এখানে একটা সংখ্যা বদলালে পরের config sync-এ **প্রতিটা PC-র আচরণ**
 * বদলে যায় (idle থ্রেশহোল্ড, ছবির উইন্ডো, স্লট)। আর টার্গেট বা ছুটি
 * বদলালে কেউ এক মিনিট কাজ না করেও পিছিয়ে বা এগিয়ে যায়।
 */

/** ISO দিন — সোম = ১ … রবি = ৭ (`weeklyOffDay`) */
const OFF_DAY_OPTIONS = [
  { value: '', label: 'Nenhuma — todos os dias são úteis' },
  { value: '1', label: 'Segunda-feira' },
  { value: '2', label: 'Terça-feira' },
  { value: '3', label: 'Quarta-feira' },
  { value: '4', label: 'Quinta-feira' },
  { value: '5', label: 'Sexta-feira' },
  { value: '6', label: 'Sábado' },
  { value: '7', label: 'Domingo' },
];

const OFF_DAY_LABEL: Record<number, string> = {
  1: 'Seg',
  2: 'Ter',
  3: 'Qua',
  4: 'Qui',
  5: 'Sex',
  6: 'Sáb',
  7: 'Dom',
};

/**
 * ⚠️ ম্যানেজার পান **শুধু ছুটির অংশটা** *(১৫ আগস্ট)*। `work_policies`
 * সার্ভারে owner-only থেকেই গেছে — মাসিক টার্গেট বা ছবির উইন্ডো বদলালে
 * প্রতিটা PC-র আচরণ বদলায়। উপরের সেকশনটা না লুকালে ম্যানেজার ট্যাব খুলেই
 * একটা ৪০৩ বাক্স দেখতেন, আর ভাবতেন কিছু ভেঙে আছে।
 */
export function PoliciesTab() {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      {user?.role === 'owner' && <WorkPoliciesSection />}
      <HolidaysSection />
    </div>
  );
}

function WorkPoliciesSection() {
  const policies = useApi((signal) => listWorkPolicies(signal), []);

  const [editing, setEditing] = useState<WorkPolicyView | null>(null);
  const [creating, setCreating] = useState(false);
  const [closing, setClosing] = useState<WorkPolicyView | null>(null);
  const [reopening, setReopening] = useState<WorkPolicyView | null>(null);

  const rows = policies.data?.rows ?? [];

  const columns: Column<WorkPolicyView>[] = [
    {
      key: 'name',
      header: 'Nome',
      render: (policy) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-ink">{policy.name}</div>
          <div className="num truncate text-[11px] text-ink-3">
            {policy.timezone}
          </div>
        </div>
      ),
    },
    {
      key: 'target',
      header: 'Meta mensal',
      align: 'right',
      render: (policy) => (
        <span className="num">
          {policy.monthlyTargetHours}
          <small className="ml-1 text-[11px] text-ink-3">h</small>
        </span>
      ),
    },
    {
      key: 'workdays',
      header: 'Dias úteis',
      align: 'right',
      render: (policy) => <span className="num">{policy.expectedWorkdays}</span>,
    },
    {
      key: 'off',
      header: 'Folga semanal',
      render: (policy) =>
        policy.weeklyOffDay === null ? (
          <span className="text-ink-3">Nenhuma</span>
        ) : (
          (OFF_DAY_LABEL[policy.weeklyOffDay] ?? String(policy.weeklyOffDay))
        ),
    },
    {
      key: 'office',
      header: 'Expediente',
      render: (policy) =>
        policy.officeFrom && policy.officeTo ? (
          <span className="num">
            {policy.officeFrom}–{policy.officeTo}
          </span>
        ) : (
          // ⚠️ "সারাদিন" মানে অ্যালার্ট কখনো চুপ থাকবে না — সেটা লুকোনো নয়
          <span className="text-ink-3">o dia todo</span>
        ),
    },
    {
      key: 'window',
      header: 'Janela de capturas de tela',
      render: (policy) => (
        <span className="num">
          {policy.screenshotFrom ?? '07:00'}–{policy.screenshotTo ?? '23:00'}
        </span>
      ),
    },
    {
      key: 'idle',
      header: 'Limite de ociosidade',
      align: 'right',
      render: (policy) => (
        <span className="num">{formatDuration(policy.idleThresholdSec)}</span>
      ),
    },
    {
      key: 'slot',
      header: 'Intervalo',
      align: 'right',
      render: (policy) => (
        <span className="num">
          {policy.slotMinutes}
          <small className="ml-1 text-[11px] text-ink-3">min</small>
        </span>
      ),
    },
    {
      key: 'people',
      header: 'Colaboradores',
      align: 'right',
      render: (policy) => <span className="num">{policy.employeeCount}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (policy) =>
        policy.isActive ? (
          <Chip tone="counted">Aberta</Chip>
        ) : (
          <Chip>Encerrada</Chip>
        ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (policy) => (
        <RowActions>
          <MiniButton onClick={() => setEditing(policy)}>Editar</MiniButton>
          {policy.isActive ? (
            <MiniButton
              tone="danger"
              onClick={() => setClosing(policy)}
              title={
                policy.employeeCount > 0
                  ? 'Mova primeiro as pessoas desta política para outra'
                  : undefined
              }
            >
              Encerrar
            </MiniButton>
          ) : (
            /**
             * ⚠️⚠️ **ফেরার পথটা এখানেই** *(G167)*। আগে এই শাখাটা খালি
             * ছিল — বন্ধ পলিসির সারিতে কেবল "Edit", আর Edit ফর্ম
             * `isActive` পাঠায়ই না। অর্থাৎ ভুল করে Close চাপলে ওয়েব
             * থেকে ফেরার কোনো উপায় ছিল না, যদিও সার্ভারে endpoint-টা
             * G85 থেকেই বসে আছে।
             *
             * ⚠️ `danger` নয় — খোলার দিকটা নিরাপদ দিক।
             */
            <MiniButton onClick={() => setReopening(policy)}>Reabrir</MiniButton>
          )}
        </RowActions>
      ),
    },
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight">
            Políticas de trabalho
          </h2>
          <p className="mt-0.5 text-xs text-ink-3">
            Meta mensal, janela de capturas de tela e limite de ociosidade — tudo
            sobre o dia de uma pessoa vem daqui
          </p>
        </div>
        <Button tone="primary" onClick={() => setCreating(true)}>
          Nova política
        </Button>
      </div>

      {/*
        ⭐ সরু ধূসর, লাল নয় — এটা কোনো ভুল নয়, একটা শর্ত। সলিড লাল রাখা
           থাকে সত্যিকারের বিপদের জন্য (নিশ্চিতকরণের বাক্সগুলো দেখুন)।
      */}
      <Notice>
        Altere um número aqui e a próxima sincronização de configuração muda{' '}
        <strong>o comportamento de todos os PCs</strong> — quando a ociosidade
        começa a contar, quando as capturas de tela são feitas. Altere a meta
        mensal e o percentual de progresso de todos muda junto.
      </Notice>

      {policies.loading && !policies.data && <Loading />}
      {policies.error && (
        <ErrorBox error={policies.error} retry={policies.reload} />
      )}

      {!policies.loading && !policies.error && rows.length === 0 && (
        <Empty
          title="Nenhuma política de trabalho ainda"
          hint="É preciso ter pelo menos uma política — sem ela ninguém tem meta mensal e o anel de progresso nunca enche. Crie uma com o padrão de 208 horas."
          action={
            <Button tone="primary" onClick={() => setCreating(true)}>
              Nova política
            </Button>
          }
        />
      )}

      {rows.length > 0 && (
        <Card padded={false}>
          <Table
            columns={columns}
            rows={rows}
            rowKey={(policy) => String(policy.id)}
            rowMuted={(policy) => !policy.isActive}
          />
        </Card>
      )}

      {(creating || editing) && (
        <PolicyForm
          key={editing?.id ?? 'new'}
          policy={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
            policies.reload();
          }}
        />
      )}

      {reopening && (
        <ReopenPolicyDialog
          policy={reopening}
          onClose={() => setReopening(null)}
          onDone={() => {
            setReopening(null);
            void policies.reload();
          }}
        />
      )}

      {closing && (
        <ClosePolicyDialog
          policy={closing}
          onClose={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            policies.reload();
          }}
        />
      )}
    </section>
  );
}

// ── policy ফর্ম ─────────────────────────────────────────────────────────────

interface PolicyFormState {
  name: string;
  monthlyTargetHours: string;
  expectedWorkdays: string;
  weeklyOffDay: string;
  screenshotFrom: string;
  screenshotTo: string;
  officeFrom: string;
  officeTo: string;
  idleThresholdSec: string;
  slotMinutes: string;
}

function PolicyForm({
  policy,
  onClose,
  onSaved,
}: {
  policy: WorkPolicyView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<PolicyFormState>({
    name: policy?.name ?? '',
    monthlyTargetHours: String(policy?.monthlyTargetHours ?? 208),
    expectedWorkdays: String(policy?.expectedWorkdays ?? 26),
    weeklyOffDay:
      policy?.weeklyOffDay === null || policy?.weeklyOffDay === undefined
        ? ''
        : String(policy.weeklyOffDay),
    screenshotFrom: policy?.screenshotFrom ?? '07:00',
    screenshotTo: policy?.screenshotTo ?? '23:00',
    // ⚠️ খালি থাকলে ৯টা–৬টা দেখানো হয়, আর সংরক্ষণে সেটাই বসে যায়।
    //    ইচ্ছাকৃত: ঘরটা ফাঁকা রেখে সংরক্ষণ করলে সার্ভার '' বাতিল করত, আর
    //    মালিক বুঝতেন না কেন কিছু হলো না।
    officeFrom: policy?.officeFrom ?? '09:00',
    officeTo: policy?.officeTo ?? '18:00',
    idleThresholdSec: String(policy?.idleThresholdSec ?? 300),
    slotMinutes: String(policy?.slotMinutes ?? 10),
  });

  const { busy, error, run } = useMutation();
  const set = (key: keyof PolicyFormState) => (value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const submit = (): void => {
    run(async () => {
      const body: WorkPolicyBody = {
        monthlyTargetHours: Number(form.monthlyTargetHours),
        expectedWorkdays: Number(form.expectedWorkdays),
        // ⚠️ `null` = "সাপ্তাহিক ছুটি নেই" — `undefined` হলে সার্ভার মানটায়
        //    হাতই দিত না, আর ছুটির দিন কখনো তোলা যেত না
        weeklyOffDay: form.weeklyOffDay === '' ? null : Number(form.weeklyOffDay),
        screenshotFrom: form.screenshotFrom,
        screenshotTo: form.screenshotTo,
        officeFrom: form.officeFrom,
        officeTo: form.officeTo,
        idleThresholdSec: Number(form.idleThresholdSec),
        slotMinutes: Number(form.slotMinutes),
      };

      if (policy) {
        await updateWorkPolicy(policy.id, { ...body, name: form.name.trim() });
      } else {
        await createWorkPolicy({ ...body, name: form.name.trim() });
      }
      onSaved();
    });
  };

  return (
    <Modal
      title={policy ? `${policy.name} — Editar` : 'Nova política de trabalho'}
      hint={
        policy && policy.employeeCount > 0
          ? policy.employeeCount === 1
            ? '1 pessoa está nesta política'
            : `${policy.employeeCount} pessoas estão nesta política`
          : undefined
      }
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            tone="primary"
            onClick={submit}
            disabled={busy || form.name.trim() === ''}
          >
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="space-y-3.5">
        <FormGrid>
          <FullWidth>
            <TextField
              label="Nome"
              value={form.name}
              onChange={set('name')}
              required
              autoFocus
              maxLength={120}
              placeholder="Equipe geral"
            />
          </FullWidth>

          <TextField
            label="Meta mensal (horas)"
            type="number"
            value={form.monthlyTargetHours}
            onChange={set('monthlyTargetHours')}
            mono
            min={1}
            max={744}
            step="0.01"
            hint="A única meta armazenada. A meta diária é derivada dela — meta mensal ÷ dias úteis. Padrão: 208."
          />
          <TextField
            label="Dias úteis esperados"
            type="number"
            value={form.expectedWorkdays}
            onChange={set('expectedWorkdays')}
            mono
            min={1}
            max={31}
            hint="Quantos dias de trabalho o mês deve ter — usado para o ritmo e para dividir a meta diária"
          />

          <SelectField
            label="Folga semanal"
            value={form.weeklyOffDay}
            onChange={set('weeklyOffDay')}
            options={OFF_DAY_OPTIONS}
            hint="Não é um bloqueio — horas trabalhadas na folga contam integralmente"
          />
          <TextField
            label="Início do expediente"
            type="time"
            value={form.officeFrom}
            onChange={set('officeFrom')}
            mono
          />
          <TextField
            label="Fim do expediente"
            type="time"
            value={form.officeTo}
            onChange={set('officeTo')}
            mono
            hint="Fora desse horário — e na folga semanal e feriados — um PC parado não gera alerta. Horas trabalhadas fora dele contam integralmente."
          />

          <TextField
            label="Limite de ociosidade"
            type="number"
            value={form.idleThresholdSec}
            onChange={set('idleThresholdSec')}
            mono
            min={10}
            max={3600}
            hint="Segundos. Quando teclado e mouse ficam parados por esse tempo, o tempo deixa de contar."
          />

          <TextField
            label="Capturas de tela a partir de"
            type="time"
            value={form.screenshotFrom}
            onChange={set('screenshotFrom')}
            mono
          />
          <TextField
            label="Capturas de tela até"
            type="time"
            value={form.screenshotTo}
            onChange={set('screenshotTo')}
            mono
            hint="Nenhuma captura de tela é feita fora dessa janela"
          />

          <TextField
            label="Intervalo (minutos)"
            type="number"
            value={form.slotMinutes}
            onChange={set('slotMinutes')}
            mono
            min={1}
            max={60}
            hint="Duração de cada célula da linha do tempo"
          />
        </FormGrid>

        <ServerError error={error} />
      </div>
    </Modal>
  );
}

/**
 * ⭐ বন্ধ পলিসি আবার খোলা *(G167)* — `ClosePolicyDialog`-এর জোড়া।
 *
 * ⚠️ এখানে `employeeCount`-এর সতর্কবার্তা **নেই**, ইচ্ছাকৃতভাবে। বন্ধ
 * করার পথে ওটা আসল বাধা (লোক থাকলে সার্ভার ফিরিয়ে দেয়), কিন্তু খোলার
 * পথে সার্ভারের একমাত্র শর্ত আলাদা: *"এটা তো এখনই খোলা"* (409)।
 * বন্ধ পলিসিতে কর্মী থাকা বৈধ, তাই ওই সংখ্যাটা এখানে ভয় দেখানো ছাড়া
 * কিছুই করত না।
 */
function ReopenPolicyDialog({
  policy,
  onClose,
  onDone,
}: {
  policy: WorkPolicyView;
  onClose: () => void;
  onDone: () => void;
}) {
  const { busy, error, run } = useMutation();

  return (
    <ConfirmDialog
      title={`Reabrir "${policy.name}"?`}
      intro="Novos colaboradores poderão ser colocados nesta política de novo. Nada muda nos meses anteriores."
      confirmLabel="Reabrir"
      tone="primary"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() =>
        run(async () => {
          await reactivateWorkPolicy(policy.id);
          onDone();
        })
      }
    />
  );
}

function ClosePolicyDialog({
  policy,
  onClose,
  onDone,
}: {
  policy: WorkPolicyView;
  onClose: () => void;
  onDone: () => void;
}) {
  const { busy, error, run } = useMutation();
  const occupied = policy.employeeCount > 0;

  return (
    <ConfirmDialog
      title={`Encerrar "${policy.name}"?`}
      intro="A política não é excluída, apenas encerrada — os meses anteriores dependem dela, então o registro permanece."
      warning={
        occupied
          ? `${policy.employeeCount === 1 ? '1 pessoa ainda está' : `${policy.employeeCount} pessoas ainda estão`} nesta política. O servidor vai recusar o encerramento — mova-as para outra política primeiro.`
          : 'Nenhum novo colaborador poderá ser colocado nesta política.'
      }
      confirmLabel="Encerrar"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() =>
        run(async () => {
          await deactivateWorkPolicy(policy.id);
          onDone();
        })
      }
    />
  );
}
