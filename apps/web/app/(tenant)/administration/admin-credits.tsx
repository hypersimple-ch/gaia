"use client";

import { writtenNumber, writtenPercent } from "@gaia/provisioning/format";
import { ActionButton, ActionToast, FieldFeedback, Input, Label, Notice, Pictogram, RefreshButton, TextField } from "@gaia/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CreditAlert } from "../../../lib/backend";
import { sessionFetch } from "../../../lib/session-fetch";
import { CreditNotices } from "../credit-notice";
import { AdminDate, AdminLoadError, AdminRefresh, AdminSkeleton, adminRefreshError, useAdminData } from "./admin-data";
import { useCreditDraft } from "./admin-credit-draft";
import { creditLimitChanges, MAX_CREDIT_LIMIT, parseCreditLimit } from "./credit-limit-draft";

// Consumption is fractional (microcredit precision, ticket #216); limits and envelopes stay whole credits.
// `writtenNumber` writes both, `writtenPercent` their share: « 42 % » (#373).

// The share of an envelope or of a limit that is consumed: rounded down, 100 % at most.
function cappedPercent(consumed: number, total: number) {
  return writtenPercent(Math.min(100, Math.floor(100 * consumed / total)));
}

type Cycle = {
  id: string; startsOn: string; endsOn: string; envelope: number;
  consumed: number;
};
type CreditSnapshot = {
  cycle: Cycle;
  members: { id: string; email: string; limit: number | null; consumed: number }[];
  byModel: { model: string; consumed: number }[];
  alerts: CreditAlert[];
  recurring?: number; supplement?: number;
  next?: { startsOn: string; endsOn: string; envelope: number };
};

const saveErrors: Readonly<Record<string, string>> = {
  limit_changed: "Une limite a été modifiée depuis l’ouverture de cette page. Actualisez les limites avant de réessayer.",
  cycle_changed: "Le cycle a changé. Actualisez les limites avant de réessayer.",
  not_found: "Un membre ne figure plus dans cette liste. Actualisez les limites avant de réessayer.",
};

export function AdminCredits() {
  const { data, dataVersion, reveal, loading, status, reload, denyAccess, replaceData } =
    useAdminData<CreditSnapshot | { cycle: null; alerts: CreditAlert[] }>("credits");
  const [, setDraft] = useCreditDraft();
  const explicitRefresh = useRef<{ dataVersion: number | undefined } | null>(null);
  useEffect(() => {
    if (loading || !explicitRefresh.current) return;
    if (dataVersion !== explicitRefresh.current.dataVersion && status === undefined) setDraft(null);
    explicitRefresh.current = null;
  }, [dataVersion, loading, status, setDraft]);
  const revealClass = reveal ? " tenant-admin-reveal" : "";
  return (
    <div className="tenant-credit-dashboard">
      <section className="tenant-admin-section" aria-labelledby="credit-cycle-heading">
        <div className="tenant-admin-section-head">
          <h2 id="credit-cycle-heading">Enveloppe de crédits IA</h2>
          {data && !data.cycle && status !== undefined && <AdminRefresh retry={reload} loading={loading} failed />}
        </div>
        {!data ? (
          status !== undefined ? <AdminLoadError status={status} retry={reload} loading={loading} />
            : <AdminSkeleton section="credits" />
        ) : !data.cycle ? (
          <div className={`tenant-admin-section${revealClass}`}>
            <p className="secondary">Aucun cycle de crédits n’est en cours. Contactez Gaia pour configurer votre enveloppe.</p>
            <CreditNotices alerts={data.alerts} scope="company" />
            <ActionToast {...(!loading && status !== undefined ? adminRefreshError : {})} error />
          </div>
        ) : (
          <div className={`tenant-admin-section tenant-credit-cycle-details${revealClass}`}>
            <p className="secondary">Début du cycle&nbsp;: <AdminDate value={data.cycle.startsOn} form="cycle" />.
              Fin du cycle&nbsp;: <AdminDate value={data.cycle.endsOn} form="cycle" />.</p>
            <dl className="tenant-credit-totals">
              <div><dt>Enveloppe du cycle</dt><dd>{writtenNumber(data.cycle.envelope)}</dd></div>
              <div><dt>Crédits consommés</dt><dd>{writtenNumber(data.cycle.consumed)} <small>{data.cycle.envelope ? cappedPercent(data.cycle.consumed, data.cycle.envelope) : "—"}</small></dd></div>
              <div><dt>Crédits restants</dt><dd>{writtenNumber(Math.max(0, data.cycle.envelope - data.cycle.consumed))}</dd></div>
            </dl>
            <CreditNotices alerts={data.alerts} scope="company" />
            {data.next && <p className="secondary">
              Niveau récurrent&nbsp;: {writtenNumber(data.recurring ?? data.cycle.envelope)} crédits.
              {(data.supplement ?? 0) > 0 && <> Supplément ponctuel&nbsp;: {writtenNumber(data.supplement!)} crédits, expirant au renouvellement.</>}
              {" "}Pour un achat ponctuel, contactez Gaia.
            </p>}
            {data.next && data.next.envelope < (data.recurring ?? data.cycle.envelope) && <Notice>
              L’enveloppe récurrente passera à {writtenNumber(data.next.envelope)} crédits le <AdminDate value={data.next.startsOn} form="cycle" />.
            </Notice>}
          </div>
        )}
      </section>
      {data?.cycle && <CreditCycle initial={data} revealClass={revealClass} reload={reload} refreshDraft={() => {
        explicitRefresh.current = { dataVersion };
        reload();
      }} explicitRefreshing={loading && explicitRefresh.current !== null}
        loading={loading} refreshFailed={status !== undefined} denyAccess={denyAccess} replaceData={replaceData} />}
    </div>
  );
}

function CreditCycle({ initial: snapshot, revealClass, reload, refreshDraft, explicitRefreshing, loading, refreshFailed, denyAccess, replaceData }: {
  initial: CreditSnapshot;
  revealClass: string;
  reload: () => void;
  refreshDraft: () => void;
  explicitRefreshing: boolean;
  loading: boolean;
  refreshFailed: boolean;
  denyAccess: () => void;
  replaceData: (data: CreditSnapshot) => void;
}) {
  const [draft, setDraft] = useCreditDraft();
  const pending = draft?.pending ?? false;
  const error = draft?.error ?? "";
  const [notice, setNotice] = useState<string>();
  const launcher = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const editing = draft !== null;
  const showRefreshError = refreshFailed && !loading;
  const { cycle, members, byModel } = snapshot;
  // Revalidation updates the displayed snapshot, never the optimistic-concurrency baseline.
  const changes = creditLimitChanges(draft);

  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing]);
  function setError(error: string) {
    setDraft(current => current && ({ ...current, error }));
  }
  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || loading || !draft) return;
    if (Object.values(draft.values).some(value => parseCreditLimit(value) === undefined)) return;
    if (!changes.length) {
      setError("Aucune limite n’a été modifiée.");
      return;
    }
    const saving = { ...draft, pending: true, error: "" };
    setDraft(saving);
    let failure = "";
    try {
      const response = await sessionFetch("/api/admin/credits/limits", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: draft.cycleId, limits: changes }),
      });
      if (response.status === 403) {
        setDraft(null);
        denyAccess();
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        failure = response.status === 413 ? "Enregistrez moins de limites à la fois."
          : saveErrors[body.error] ?? "Impossible d’enregistrer les limites. Réessayez.";
        return;
      }
      replaceData(await response.json());
      setDraft(current => current === saving ? null : current);
      setNotice("Limites enregistrées");
      requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
    } catch {
      failure = "Impossible de confirmer l’enregistrement. Actualisez les limites avant de réessayer.";
    } finally {
      setDraft(current => current === saving ? { ...current, pending: false, error: failure } : current);
    }
  }

  return (
    <>
      <section className={`tenant-admin-section${revealClass}`} aria-labelledby="credit-limit-heading">
        <div className="tenant-admin-section-head">
          <div>
            <h2 id="credit-limit-heading">Limites individuelles</h2>
            <p className="secondary" id="credit-limit-help">Tous les membres partagent l’enveloppe du cycle par défaut. Vous pouvez fixer une limite individuelle mensuelle par membre, sans réserver de crédits.</p>
          </div>
          {!editing && <div className="tenant-admin-toolbar">
            <AdminRefresh retry={reload} loading={loading} failed={refreshFailed} />
            <ActionButton ref={launcher} variant="secondary" size="md" type="button" isDisabled={loading} onPress={() => {
              setDraft({
                cycleId: cycle.id,
                previousLimits: {},
                values: {},
                pending: false,
                error: "",
              });
              setNotice(undefined);
            }}>Modifier les limites</ActionButton>
          </div>}
        </div>
        <form method="post" aria-labelledby="credit-limit-heading" aria-describedby="credit-limit-help" onSubmit={save}>
          <div className="gaia-table-scroll" role="region" aria-labelledby="credit-limit-heading" tabIndex={0}>
            <table className="gaia-table tenant-credit-table" role="table" aria-labelledby="credit-limit-heading">
              <thead role="rowgroup"><tr role="row">
                <th scope="col" role="columnheader">Membre</th><th scope="col" role="columnheader">Limite</th>
                <th scope="col" role="columnheader">Consommé</th><th scope="col" role="columnheader">Restant</th>
              </tr></thead>
              <tbody role="rowgroup">
                {members.map(({ id, email, limit, consumed }, index) => {
                  const hasPositiveLimit = limit !== null && limit > 0;
                  const atThreshold = hasPositiveLimit && 5 * consumed >= 4 * limit;
                  const value = draft?.values[id];
                  const invalidLimit = value !== undefined && parseCreditLimit(value) === undefined;
                  return <tr key={id} role="row">
                    <th scope="row" role="rowheader">{email}</th>
                    <td role="cell" data-label={editing ? undefined : "Limite"}>
                      {editing ? (
                        <TextField className="gaia-text-field tenant-credit-field" name={`limit-${id}`} type="number"
                          isReadOnly={pending} isInvalid={invalidLimit} value={value ?? (limit === null ? "" : String(limit))} onChange={value => {
                            setDraft(current => current && ({
                              ...current,
                              previousLimits: id in current.previousLimits
                                ? current.previousLimits : { ...current.previousLimits, [id]: limit },
                              values: { ...current.values, [id]: value },
                              error: "",
                            }));
                          }}>
                          <Label className="gaia-label">Limite en crédits<span className="tenant-credit-sr"> pour {email}</span></Label>
                          <Input ref={index === 0 ? firstField : undefined} className="gaia-input"
                            inputMode="numeric" min={0} max={MAX_CREDIT_LIMIT} step={1} placeholder="Aucune" />
                          <FieldFeedback error={invalidLimit ? "Saisissez un nombre entier positif ou nul, ou laissez vide pour ne pas fixer de limite." : undefined} />
                        </TextField>
                      ) : limit === null ? "Aucune" : writtenNumber(limit)}
                    </td>
                    <td role="cell" data-label="Consommé">
                      <span className="tenant-credit-consumed">
                        {writtenNumber(consumed)}
                        {hasPositiveLimit && <>
                          <meter aria-hidden="true" max={limit} value={Math.min(consumed, limit)}
                            data-threshold={atThreshold || undefined} />
                          <small>({cappedPercent(consumed, limit)})</small>
                          {atThreshold && <Pictogram name="alerte" className="tenant-credit-threshold" />}
                        </>}
                      </span>
                    </td>
                    <td role="cell" data-label="Restant">{limit === null ? "—" : writtenNumber(Math.max(0, limit - consumed))}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          {editing && (
            <div className="tenant-credit-edit">
              {error && <div ref={errorSummary} tabIndex={-1}><Notice error>{error}</Notice></div>}
              <div className="tenant-admin-toolbar">
                <RefreshButton aria-label="Actualiser les limites" onPress={refreshDraft}
                  isDisabled={pending || loading && !explicitRefreshing} isPending={explicitRefreshing} />
                <ActionButton variant="secondary" size="md" type="button" isDisabled={pending} onPress={() => {
                  setDraft(null);
                  requestAnimationFrame(() => launcher.current?.focus());
                }}>Annuler</ActionButton>
                <ActionButton variant="primary" size="md" type="submit"
                  isDisabled={loading && !pending} isPending={pending} pendingLabel="Enregistrement…">
                  Enregistrer les limites
                </ActionButton>
              </div>
              {refreshFailed && (
                <div className="tenant-admin-toolbar">
                  <p className="secondary">Échec de lecture&nbsp;: réessayer sans effacer le brouillon.</p>
                  <AdminRefresh retry={reload} loading={loading} failed />
                </div>
              )}
            </div>
          )}
        </form>
      </section>

      <section className={`tenant-admin-section${revealClass}`} aria-labelledby="credit-model-heading">
        <h2 id="credit-model-heading">Consommation par modèle</h2>
        {!byModel.length ? <p className="secondary">Aucun crédit consommé pour ce cycle.</p> : (
          <dl className="tenant-credit-models">
            {byModel.map(({ model, consumed }) => (
              <div key={model}><dt title={model}>{model}</dt><dd>
                <meter aria-hidden="true" max={cycle.consumed || 1} value={consumed} />
                <span>{writtenPercent(cycle.consumed ? Math.round(100 * consumed / cycle.consumed) : 0)}</span>
                <small>{writtenNumber(consumed)} {consumed === 1 ? "crédit" : "crédits"}</small></dd></div>
            ))}
          </dl>
        )}
      </section>
      <ActionToast title={notice ?? (showRefreshError ? adminRefreshError.title : undefined)}
        description={showRefreshError ? (notice ? "Actualisation impossible. " + adminRefreshError.description : adminRefreshError.description) : undefined}
        error={showRefreshError} href={notice ? "/administration?onglet=journal" : undefined} linkLabel="Voir le journal"
        onDismiss={() => setNotice(undefined)} />
    </>
  );
}
