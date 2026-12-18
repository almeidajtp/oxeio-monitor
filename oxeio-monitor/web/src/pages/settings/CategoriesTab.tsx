import { useState } from 'react';

import {
  createCategory,
  deleteCategory,
  listCategories,
  recategorize,
  updateCategory,
  type CategoryRuleView,
  type CreateCategoryBody,
  type MatchType,
  type Productivity,
} from '../../api/activity';
import { useApi } from '../../api/useApi';
import { Card } from '../../components/Card';
import { Button } from '../../components/Page';
import { Empty, ErrorBox, Loading } from '../../components/States';
import { Table, type Column } from '../../components/Table';
import { formatCount } from '../../lib/format';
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
 * D06 — ক্যাটাগরির নিয়ম (owner-only)।
 *
 * ⭐ এই পর্দার দুটো কথা না বললে সবাই ঠকে:
 *
 *   ১· **ছোট priority আগে জেতে।** ২০০ দিলে সেটা "বেশি গুরুত্ব" নয়, বরং
 *      কার্যত সবার শেষে। seed-এ ব্রাউজারের নিয়ম ২০০, বাকিরা ১০০ — অর্থাৎ
 *      ডোমেইনের নিয়ম ব্রাউজারের নিয়মকে হারায়।
 *
 *   ২· **ক্যাটাগরি বসে ingest-এর সময়, পড়ার সময় নয়।** নিয়ম বদলালে পুরোনো
 *      সারিতে পুরোনো সিদ্ধান্তই বসে থাকে — তাই recategorize বোতামটা আছে,
 *      আর সেটা না চালালে রিপোর্ট সপ্তাহের পর সপ্তাহ পুরোনো নিয়মে চলে।
 */

const MATCH_LABEL: Record<MatchType, string> = {
  process: 'Processo',
  domain: 'Domínio',
  title_regex: 'Regex do título',
};

const MATCH_OPTIONS = [
  { value: 'process', label: 'Processo — code.exe' },
  { value: 'domain', label: 'Domínio — youtube.com' },
  { value: 'title_regex', label: 'Regex do título' },
];

/** ⭐ মকআপের ভাষাই রাখা হয়েছে — রিপোর্টের লেজেন্ডেও এই তিনটে শব্দই */
const CATEGORY_OPTIONS = [
  { value: 'productive', label: 'Produtivo' },
  { value: 'neutral', label: 'Neutro' },
  { value: 'unproductive', label: 'Improdutivo' },
];

const CATEGORY_LABEL: Record<Productivity, string> = {
  productive: 'Produtivo',
  neutral: 'Neutro',
  unproductive: 'Improdutivo',
};

const PATTERN_HINT: Record<MatchType, string> = {
  process:
    'Só o nome do arquivo — nunca o caminho completo (por exemplo, code.exe). O agente envia apenas o nome.',
  domain:
    'Só o domínio, nunca a URL completa (por exemplo, youtube.com). URLs completas nunca são armazenadas, então uma regra com "/" nunca vai corresponder a nada.',
  title_regex:
    'Uma regex JavaScript, sem diferenciar maiúsculas de minúsculas. Comparada com o título da janela.',
};

export function CategoriesTab() {
  const rules = useApi((signal) => listCategories(signal), []);

  const [editing, setEditing] = useState<CategoryRuleView | null>(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<CategoryRuleView | null>(null);
  const [rerunning, setRerunning] = useState(false);
  /** শেষ কাজের ফল — মুছে ফেলা বা recategorize-এর পর কী হলো */
  const [outcome, setOutcome] = useState<string | null>(null);

  const rows = rules.data ?? [];

  const columns: Column<CategoryRuleView>[] = [
    {
      key: 'priority',
      header: 'Prioridade',
      align: 'right',
      render: (rule) => <span className="num">{rule.priority}</span>,
    },
    {
      key: 'matchType',
      header: 'Tipo',
      render: (rule) => <Chip>{MATCH_LABEL[rule.matchType]}</Chip>,
    },
    {
      key: 'pattern',
      header: 'Padrão',
      render: (rule) => <span className="num">{rule.pattern}</span>,
    },
    {
      key: 'displayName',
      header: 'Exibido como',
      render: (rule) => rule.displayName,
    },
    {
      key: 'category',
      header: 'Categoria',
      // ⭐ ব্র্যান্ডের নিয়মটাই এখানে হুবহু খাটে: নিরেট `ink` = গোনা হওয়া
      //    কাজ, ধূসর = গোনা হয়নি। লাল ব্যবহার করা হয়নি — unproductive
      //    হওয়া কোনো ভুল নয়, শুধু একটা শ্রেণি।
      render: (rule) => (
        <Chip tone={rule.category === 'productive' ? 'counted' : 'muted'}>
          {CATEGORY_LABEL[rule.category]}
        </Chip>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (rule) => (
        <RowActions>
          <MiniButton onClick={() => setEditing(rule)}>Editar</MiniButton>
          <MiniButton tone="danger" onClick={() => setRemoving(rule)}>
            Excluir
          </MiniButton>
        </RowActions>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <Notice>
        <strong>O menor número vence</strong> — a primeira regra que corresponder
        é a que vale, e a lista abaixo está exatamente nessa ordem, então uma regra
        mais acima vence uma mais abaixo. Definir 200 não significa "mais
        importante"; coloca a regra praticamente por último.
      </Notice>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button onClick={() => setRerunning(true)}>
          Aplicar regras a linhas antigas
        </Button>
        <Button tone="primary" onClick={() => setCreating(true)}>
          Nova regra
        </Button>
      </div>

      {outcome && (
        <div role="status">
          <Notice>{outcome}</Notice>
        </div>
      )}

      {rules.loading && !rules.data && <Loading />}
      {rules.error && <ErrorBox error={rules.error} retry={rules.reload} />}

      {!rules.loading && !rules.error && rows.length === 0 && (
        <Empty
          title="Nenhuma regra de categoria"
          hint="Sem regras, todo app e site fica como 'desconhecido' e nenhuma pontuação de produtividade é gerada. A instalação inicial normalmente cria mais de 80 regras — não ter nenhuma não é normal."
          action={
            <Button tone="primary" onClick={() => setCreating(true)}>
              Nova regra
            </Button>
          }
        />
      )}

      {rows.length > 0 && (
        <Card
          padded={false}
          title={`Regras · ${rows.length}`}
          hint="Comparadas exatamente na ordem abaixo"
        >
          <Table
            columns={columns}
            rows={rows}
            rowKey={(rule) => String(rule.id)}
          />
        </Card>
      )}

      {(creating || editing) && (
        <RuleForm
          key={editing?.id ?? 'new'}
          rule={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={(message) => {
            setCreating(false);
            setEditing(null);
            setOutcome(message);
            rules.reload();
          }}
        />
      )}

      {removing && (
        <RemoveDialog
          rule={removing}
          onClose={() => setRemoving(null)}
          onDone={(message) => {
            setRemoving(null);
            setOutcome(message);
            rules.reload();
          }}
        />
      )}

      {rerunning && (
        <RecategorizeDialog
          onClose={() => setRerunning(false)}
          onDone={(message) => {
            setRerunning(false);
            setOutcome(message);
          }}
        />
      )}
    </div>
  );
}

// ── রুল যোগ ও সম্পাদনা ──────────────────────────────────────────────────────

function RuleForm({
  rule,
  onClose,
  onSaved,
}: {
  rule: CategoryRuleView | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [matchType, setMatchType] = useState<MatchType>(
    rule?.matchType ?? 'domain',
  );
  const [pattern, setPattern] = useState(rule?.pattern ?? '');
  const [displayName, setDisplayName] = useState(rule?.displayName ?? '');
  const [category, setCategory] = useState<Productivity>(
    rule?.category ?? 'neutral',
  );
  const [priority, setPriority] = useState(String(rule?.priority ?? 100));

  const { busy, error, run } = useMutation();

  const incomplete = pattern.trim() === '' || displayName.trim() === '';

  const submit = (): void => {
    run(async () => {
      const body: CreateCategoryBody = {
        matchType,
        pattern: pattern.trim(),
        displayName: displayName.trim(),
        category,
        priority: Number(priority),
      };

      if (rule) {
        await updateCategory(rule.id, body);
        // ⚠️ রুল **বদলানোর** পর `onlyUnmatched: false` লাগে — পুরোনো
        //    সিদ্ধান্ত বসানো সারিগুলো নইলে পুরোনোই থেকে যেত
        onSaved(
          'Regra alterada. As linhas já armazenadas mantêm a decisão antiga — use "Aplicar regras a linhas antigas" e escolha "Todas as linhas".',
        );
      } else {
        await createCategory(body);
        onSaved(
          'Nova regra adicionada. Ela vale para os dados que chegarem a partir de agora; para aplicá-la também às linhas antigas desconhecidas, use "Aplicar regras a linhas antigas".',
        );
      }
    });
  };

  return (
    <Modal
      title={rule ? 'Editar regra' : 'Nova regra de categoria'}
      hint="Em qual categoria um app ou site se encaixa"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button tone="primary" onClick={submit} disabled={busy || incomplete}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="space-y-3.5">
        <FormGrid>
          <SelectField
            label="Comparar por"
            value={matchType}
            onChange={(value) => setMatchType(value as MatchType)}
            options={MATCH_OPTIONS}
          />
          <SelectField
            label="Categoria"
            value={category}
            onChange={(value) => setCategory(value as Productivity)}
            options={CATEGORY_OPTIONS}
          />

          <FullWidth>
            <TextField
              label="Padrão"
              value={pattern}
              onChange={setPattern}
              required
              mono
              autoFocus
              maxLength={260}
              hint={PATTERN_HINT[matchType]}
            />
          </FullWidth>

          <TextField
            label="Exibido como"
            value={displayName}
            onChange={setDisplayName}
            required
            maxLength={100}
            hint="É o nome que os relatórios vão usar"
          />

          <TextField
            label="Prioridade"
            type="number"
            value={priority}
            onChange={setPriority}
            mono
            min={1}
            max={1000}
            hint="O menor número vence. O padrão é 100; as regras gerais de navegador ficam em 200, então uma regra para um domínio específico vence elas."
          />
        </FormGrid>

        <ServerError error={error} />
      </div>
    </Modal>
  );
}

// ── মোছা ────────────────────────────────────────────────────────────────────

function RemoveDialog({
  rule,
  onClose,
  onDone,
}: {
  rule: CategoryRuleView;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { busy, error, run } = useMutation();

  return (
    <ConfirmDialog
      title={`Excluir a regra "${rule.pattern}"?`}
      intro={`${MATCH_LABEL[rule.matchType]} · ${rule.displayName} · ${CATEGORY_LABEL[rule.category]}`}
      warning="Todas as linhas que esta regra tinha categorizado viram 'desconhecido' na hora — esse tempo sai da pontuação de produtividade. Ao final, você verá quantas linhas foram afetadas."
      confirmLabel="Excluir"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() =>
        run(async () => {
          const result = await deleteCategory(rule.id);
          // ⭐ সার্ভারের `hint` হুবহু দেখানো হয় — ওখানেই লেখা আছে এরপর কী করতে হবে
          onDone(
            result.orphanedRows === 0
              ? `Regra excluída. ${result.hint}`
              : `Regra excluída — ${formatCount(result.orphanedRows)} ${result.orphanedRows === 1 ? 'linha agora está desconhecida' : 'linhas agora estão desconhecidas'}. ${result.hint}`,
          );
        })
      }
    />
  );
}

// ── পুরোনো সারিতে নিয়ম বসানো ────────────────────────────────────────────────

/**
 * ⚠️ কাজটা **সিনক্রোনাস** — এক মাসে লাখখানেক সারিতে কয়েক সেকেন্ড লাগতে
 *    পারে, আর ততক্ষণ ব্রাউজার অপেক্ষা করে। তাই বোতামে "অপেক্ষা করুন…"
 *    লেখা ওঠে; নইলে কেউ ভাবত ক্লিকটা লাগেনি আর বারবার চাপত।
 */
function RecategorizeDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [onlyUnmatched, setOnlyUnmatched] = useState(true);
  const { busy, error, run } = useMutation();

  return (
    <Modal
      title="Aplicar regras a linhas antigas"
      hint="As categorias são definidas quando os dados chegam, não quando são lidos"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            tone="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await recategorize(onlyUnmatched);
                onDone(
                  `${formatCount(result.scanned)} ${result.scanned === 1 ? 'linha analisada' : 'linhas analisadas'}, ${formatCount(result.changed)} ${result.changed === 1 ? 'mudou' : 'mudaram'} de categoria.`,
                );
              })
            }
          >
            {busy ? 'Aguarde…' : 'Executar'}
          </Button>
        </>
      }
    >
      <div className="space-y-3.5">
        <Notice>
          Quando uma regra muda, <strong>as linhas antigas mantêm a decisão antiga</strong> —
          a categoria é gravada no momento em que os dados são armazenados. Sem
          isso, os relatórios mostram as regras novas enquanto os números ainda
          seguem as antigas.
        </Notice>

        <fieldset className="space-y-2">
          <legend className="mb-1 text-[12px] font-medium text-ink-2">
            Em quais linhas aplicar
          </legend>

          <Choice
            checked={onlyUnmatched}
            onChange={() => setOnlyUnmatched(true)}
            title="Só linhas desconhecidas"
            body="Rápido. Basta isso depois de adicionar uma regra nova."
          />
          <Choice
            checked={!onlyUnmatched}
            onChange={() => setOnlyUnmatched(false)}
            title="Todas as linhas"
            body="Mais lento, e o navegador espera alguns segundos. É o necessário depois de alterar ou excluir uma regra — senão as decisões antigas permanecem."
          />
        </fieldset>

        <ServerError error={error} />
      </div>
    </Modal>
  );
}

function Choice({
  checked,
  onChange,
  title,
  body,
}: {
  checked: boolean;
  onChange: () => void;
  title: string;
  body: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 transition ${
        checked ? 'border-brand bg-brand-bg/40' : 'border-line bg-surface'
      }`}
    >
      <input
        type="radio"
        checked={checked}
        onChange={onChange}
        className="mt-0.5 accent-brand"
      />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-ink">{title}</span>
        <span className="mt-0.5 block text-[11.5px] leading-relaxed text-ink-3">
          {body}
        </span>
      </span>
    </label>
  );
}
