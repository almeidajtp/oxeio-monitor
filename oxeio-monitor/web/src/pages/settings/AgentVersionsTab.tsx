import { useState } from 'react';

import {
  listAgentVersions,
  listDevices,
  publishAgentVersion,
  setAgentRollout,
  STAGE_LABEL,
  type AgentVersionView,
  type DeviceView,
  type RolloutStage,
} from '../../api/admin';
import { useApi } from '../../api/useApi';
import { Card } from '../../components/Card';
import { Button } from '../../components/Page';
import { Empty, ErrorBox, Loading } from '../../components/States';
import { Table } from '../../components/Table';
import { FleetCard } from './FleetCard';
import { formatBytes, formatDateTime } from '../../lib/format';
import {
  Chip,
  FormGrid,
  FullWidth,
  Modal,
  Notice,
  SelectField,
  ServerError,
  TextAreaField,
  TextField,
  useMutation,
} from './ui';

/**
 * **H04 · G59** — এজেন্টের নতুন ভার্সন বিলি করা।
 *
 * ⚠️⚠️ `agent_versions` টেবিলটা এতদিন **শুধু পড়া হতো**। ধাপে ধাপে
 * রোলআউট, canary, sha256 যাচাই, `halted` দিয়ে থামানো — সবকিছু তৈরি ছিল,
 * কিন্তু ওই টেবিলে সারি বসানোর কোনো পথ কোথাও ছিল না। ফলে নতুন MSI
 * ১৫টা PC-তে পৌঁছানোর একমাত্র উপায় ছিল প্রতিটা মেশিনে হাতে গিয়ে বসানো।
 *
 * ⭐ এই পাতাটাই সেই ফাঁকটা বন্ধ করে — কিন্তু ইচ্ছাকৃতভাবে **ছোট**:
 * তালিকা, একটা "Publish", আর ধাপ বদলানোর একটা ড্রপডাউন। এর বেশি কিছু
 * (আপলোড, বিল্ড ট্রিগার) এখানে নেই; MSI সার্ভারে কপি করাটা আলাদা কাজ।
 */
export function AgentVersionsTab() {
  const { data, loading, error, reload } = useApi(
    (signal) => listAgentVersions(signal),
    [],
  );

  const [publishing, setPublishing] = useState(false);
  const rows = data ?? [];

  /**
   * ⭐ পাইলট বাছার তালিকা — `FleetCard`-ও এই একই কল করে।
   *
   * ⚠️ ব্যর্থ হলে চুপচাপ খালি তালিকা: ডিভাইস আনতে না পারা মানে ভার্সনের
   * পাতাটাই ভেঙে দেখানো নয় — ধাপ বদলানো তখনো কাজ করবে।
   */
  const fleet = useApi((signal) => listDevices(signal), []);
  const devices = fleet.data ?? [];

  return (
    <div className="space-y-4">
      {/*
        ⚠️ এই সতর্কতাটা সবার উপরে, আর সবসময় — কারণ ভুল বিল্ড বেরিয়ে
        গেলে ফেরার স্বয়ংক্রিয় পথ **নেই** (G69, ইচ্ছাকৃত)। যিনি
        "Everyone" বাছবেন, তিনি যেন আগেই জানেন।
      */}
      <Notice tone="attention">
        Não existe reversão automática. Se uma versão der problema, você pode
        interrompê-la aqui — mas os PCs que já a receberam precisam ser
        corrigidos manualmente. Comece com <strong>poucos PCs</strong> e espere um dia.
      </Notice>

      <Card
        title="Versões do agente"
        hint="Qual versão é oferecida a cada PC, e para quantos"
        padded={false}
        actions={<Button onClick={() => setPublishing(true)}>Publicar</Button>}
      >
        {loading && <Loading />}
        {error && <ErrorBox error={error} retry={reload} />}
        {!loading && !error && rows.length === 0 && (
          <Empty
            title="Nada publicado ainda"
            hint="Os agentes continuam rodando a versão instalada manualmente — só nunca recebem oferta de atualização."
          />
        )}
        {rows.length > 0 && <VersionTable
          rows={rows}
          devices={devices} onChanged={reload} />}
      </Card>

      {/*
        ⭐⭐ **কোন PC কোন বিল্ডে** *(১৮ আগস্ট)* — উপরের টেবিল বলে কোন
           ভার্সনে **কতগুলো** PC আছে, কিন্তু **কোনগুলো** সেটা পর্দার
           কোথাও ছিল না। মালিকের প্রশ্নটা ছিল ঠিক তাই।

        ⚠️ নতুন "Devices" ট্যাব **নয়** (G89 — সেটা মালিক নিজেই তুলে দিতে
           বলেছিলেন)। এখানে বসেছে কারণ প্রশ্নটা এই ট্যাবেই ওঠে, আর
           দুটো সংখ্যা পাশাপাশি থাকলে সেগুলো একমত কিনা তাও দেখা যায়।
      */}
      <FleetCard versions={rows} />

      {publishing && (
        <PublishDialog
          onClose={() => setPublishing(false)}
          onDone={() => {
            setPublishing(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

function VersionTable({
  rows,
  devices,
  onChanged,
}: {
  rows: AgentVersionView[];
  /** ⭐ পাইলট বাছার তালিকা — খালি হলে শুধু "Nobody" থাকে */
  devices: DeviceView[];
  onChanged: () => void;
}) {
  const { busy, error, run } = useMutation();

  return (
    <>
      <ServerError error={error} />
      <Table
        rows={rows}
        rowKey={(r) => r.version}
        columns={[
          {
            key: 'version',
            header: 'Versão',
            render: (r) => (
              <span className="num font-semibold">{r.version}</span>
            ),
          },
          {
            key: 'stage',
            header: 'Liberada para',
            render: (r) => (
              <select
                value={r.rolloutStage}
                disabled={busy}
                onChange={(e) =>
                  run(async () => {
                    await setAgentRollout(
                      r.version,
                      e.target.value as RolloutStage,
                    );
                    onChanged();
                  })
                }
                className="rounded-md border border-line bg-surface px-2 py-1 text-[12.5px]"
              >
                {(
                  ['canary', 'partial', 'all', 'halted'] as const
                ).map((stage) => (
                  <option key={stage} value={stage}>
                    {STAGE_LABEL[stage]}
                  </option>
                ))}
              </select>
            ),
          },
          {
            /**
             * ⭐⭐ **বেছে দেওয়া PC** *(মালিকের চাওয়া, ১ সেপ্টেম্বর ২০২৬:
             * "OX-05 ei update age powa dorkar")*।
             *
             * ⚠️⚠️ রোলআউট চলে **মেশিন ধরে** (হ্যাশ-বালতি), মানুষ ধরে নয় —
             * তাই যে PC-তে বাগটা ধরা পড়ে, সংশোধনটা ঠিক সেখানেই আগে
             * পরীক্ষা করা যেত না। মাঠে: OX-05-এর বালতি ৮৬, অথচ canary ৭।
             *
             * ⚠️ `Stopped`-এ পাইলটও পায় না — জরুরি ব্রেক সবার জন্য।
             *    সেটা সার্ভারের নিয়মে বাঁধা, পর্দার সদিচ্ছায় নয়।
             */
            key: 'pilot',
            header: 'Primeiro para',
            render: (r) => (
              <select
                value={r.pilotDeviceId ?? ''}
                disabled={busy}
                title="Este PC recebe a versão independentemente da etapa de distribuição"
                onChange={(e) =>
                  run(async () => {
                    await setAgentRollout(
                      r.version,
                      r.rolloutStage,
                      e.target.value === '' ? null : Number(e.target.value),
                    );
                    onChanged();
                  })
                }
                className="rounded-md border border-line bg-surface px-2 py-1 text-[12.5px]"
              >
                {/* ⚠️ খালি ঘরটা "কেউ নয়" — ফাঁকা দেখতে যেন প্রশ্ন না জাগে */}
                <option value="">Ninguém</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.employee?.fullName ?? d.hostname}
                  </option>
                ))}
              </select>
            ),
          },
          {
            key: 'devices',
            header: 'PCs nesta versão',
            align: 'right',
            render: (r) => <span className="num">{r.devicesOn}</span>,
          },
          {
            key: 'size',
            header: 'Tamanho',
            align: 'right',
            render: (r) =>
              /*
                ⚠️ সারি আছে কিন্তু ফাইলটা ডিস্কে নেই — এজেন্ট নামাতে গিয়ে
                   ৪০৪ পেত আর owner জানতেনই না। তাই এটা লাল করে বলা।
              */
              r.fileMissing ? (
                <Chip tone="attention">MSI ausente</Chip>
              ) : (
                <span className="num text-ink-3">
                  {formatBytes(r.sizeBytes)}
                </span>
              ),
          },
          {
            key: 'download',
            header: '',
            /*
              ⭐⭐ **হাতে বসানোর জন্য MSI নামানো** *(১৮ আগস্ট)*।

              ⚠️⚠️ ০.৪.১-এর **আগের** এজেন্টে tray-তে "Install update"
                 মেনুটাই নেই, তাই ধাপে ধাপে রোলআউট ওই PC-গুলোয় পৌঁছায় না —
                 ফাইলটা নেমে পড়ে থাকে, কেউ জানে না। ওখানে একবার হাতে
                 বসাতে হয়, আর তার জন্য MSI-টা হাতে পাওয়ার কোনো পথই ছিল না।

              ⚠️ সাধারণ `<a download>` — কোনো JS নয়। ফাইলটা ৬২ MB, আর
                 fetch দিয়ে মেমরিতে তুলে blob বানালে বড় ফাইলে ব্রাউজার
                 অকারণে ভুগত; ব্রাউজারের নিজের ডাউনলোডই এখানে সঠিক যন্ত্র।
            */
            render: (r) =>
              r.fileMissing ? null : (
                <a
                  href={`/api/v1/agent-versions/${encodeURIComponent(r.version)}/download`}
                  download
                  className="rounded-md border border-line px-2 py-1 text-[12px] text-ink-2 transition hover:border-brand hover:text-ink"
                >
                  Baixar MSI
                </a>
              ),
          },
          {
            key: 'released',
            header: 'Publicada em',
            render: (r) => (
              <span className="num text-ink-3">
                {formatDateTime(r.releasedAt)}
              </span>
            ),
          },
          {
            key: 'notes',
            header: '',
            render: (r) =>
              r.isMandatory ? <Chip tone="pending">Obrigatória</Chip> : null,
          },
        ]}
      />
    </>
  );
}

/**
 * ⚠️ এখানে **sha256 চাওয়া হয় না** — সার্ভার নিজে ফাইলটা পড়ে হিসাব করে।
 * হাতে বসানো হ্যাশে একটা অক্ষর ভুল হলে ১৫টা PC ফাইলটা নামাত, হ্যাশ না
 * মেলায় বাতিল করত, আবার নামাত — চিরকাল।
 */
function PublishDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: () => void;
}) {
  const { busy, error, run } = useMutation();

  const [version, setVersion] = useState('');
  const [msiPath, setMsiPath] = useState('updates/oXeioAgent.msi');
  const [notes, setNotes] = useState('');
  const [stage, setStage] = useState<RolloutStage>('canary');

  const ready = /^\d+\.\d+\.\d+/.test(version) && msiPath.trim().length > 0;

  return (
    <Modal
      title="Publicar uma versão do agente"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            tone="primary"
            disabled={busy || !ready}
            onClick={() =>
              run(async () => {
                await publishAgentVersion({
                  version: version.trim(),
                  msiPath: msiPath.trim(),
                  releaseNotes: notes.trim() || undefined,
                  rolloutStage: stage,
                });
                onDone();
              })
            }
          >
            Publicar
          </Button>
        </div>
      }
    >
      <ServerError error={error} />

      <Notice>
        Copie primeiro o <code>oXeioAgent.msi</code> gerado para a pasta de
        armazenamento do servidor — aqui só se registra onde ele está. O checksum
        é lido do próprio arquivo.
      </Notice>

      <FormGrid>
        <TextField
          label="Versão"
          value={version}
          onChange={setVersion}
          placeholder="0.2.0"
          hint="Precisa ser mais nova que a última, senão nenhum agente a receberá"
          mono
          required
          autoFocus
        />

        <SelectField
          label="Liberar para"
          value={stage}
          onChange={(v) => setStage(v as RolloutStage)}
          options={[
            { value: 'canary', label: STAGE_LABEL.canary },
            { value: 'partial', label: STAGE_LABEL.partial },
            { value: 'all', label: STAGE_LABEL.all },
          ]}
          hint="Comece pequeno — uma versão com problema não pode ser revertida automaticamente"
        />

        <FullWidth>
          <TextField
            label="Caminho no servidor"
            value={msiPath}
            onChange={setMsiPath}
            hint="Dentro da pasta de armazenamento, ex.: updates/oXeioAgent-0.2.0.msi"
            mono
            required
          />
        </FullWidth>

        <FullWidth>
          <TextAreaField
            label="O que mudou"
            value={notes}
            onChange={setNotes}
            hint="Opcional — mas daqui a um mês este será o único registro do motivo"
          />
        </FullWidth>
      </FormGrid>
    </Modal>
  );
}
