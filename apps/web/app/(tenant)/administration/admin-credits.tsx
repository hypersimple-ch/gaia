"use client";

import { ActionButton, ActionToast, FieldFeedback, Input, Label, Notice, Pictogram, RefreshButton, TextField } from "@gaia/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CreditAlert } from "../../../lib/backend";
import { CreditNotices } from "../credit-notice";
import { AdminDate, AdminLoadError, AdminRefresh, AdminSkeleton, adminRefreshError, useAdminData } from "./admin-data";
import { creditDraftDelta, useCreditDraft, useNextCreditDraft } from "./admin-credit-draft";

// Consumption is fractional (microcredit precision, ticket #216); budgets and envelopes stay whole credits.
const units = new Intl.NumberFormat("fr-CH", { maximumFractionDigits: 6 });
const percent = new Intl.NumberFormat("fr-CH", { style: "percent" });

function budgetPercent(consumed: number, budget: number) {
  return percent.format(Math.floor(100 * consumed / budget) / 100);
}

type Cycle = {
  id: string; startsOn: string; endsOn: string; envelope: number;
  allocated: number; unallocated: number; consumed: number;
};
type CreditSnapshot = {
  cycle: Cycle;
  members: { id: string; email: string; budget: number; consumed: number }[];
  byModel: { model: string; consumed: number }[];
  alerts: CreditAlert[];
  recurring?: number; supplement?: number;
  next?: { startsOn: string; endsOn: string; envelope: number; allocated: number;
    members: { id: string; email: string; budget: number }[] };
};

const saveErrors: Readonly<Record<string, string>> = {
  allocation_changed: "Un budget a été modifié depuis l’ouverture de cette page. Actualisez les budgets avant de réessayer.",
  budget_below_usage: "La consommation a augmenté. Actualisez les budgets : aucun budget ne peut être inférieur aux crédits déjà consommés.",
  cycle_changed: "Le cycle a changé. Actualisez les budgets avant de réessayer.",
  envelope_exceeded: "Le total attribué dépasse l’enveloppe. Réduisez un budget ou libérez des crédits non consommés dans ce même enregistrement.",
  not_found: "Un membre ne figure plus dans cette liste. Actualisez les budgets avant de réessayer.",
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
            <p className="secondary">Début du cycle : <AdminDate value={data.cycle.startsOn} />.
              Fin du cycle : <AdminDate value={data.cycle.endsOn} />.</p>
            <dl className="tenant-credit-totals">
              <div><dt>Enveloppe du cycle</dt><dd>{units.format(data.cycle.envelope)}</dd></div>
              <div><dt>Crédits attribués</dt><dd>{units.format(data.cycle.allocated)}</dd></div>
              <div><dt>Crédits non attribués</dt><dd>{units.format(data.cycle.unallocated)}</dd></div>
              <div><dt>Crédits consommés</dt><dd>{units.format(data.cycle.consumed)} <small>{data.cycle.envelope ? budgetPercent(data.cycle.consumed, data.cycle.envelope) : "—"}</small></dd></div>
            </dl>
            <CreditNotices alerts={data.alerts} scope="company" />
            {data.next && <p className="secondary">
              Niveau récurrent : {units.format(data.recurring ?? data.cycle.envelope)} crédits.
              {(data.supplement ?? 0) > 0 && <> Supplément ponctuel : {units.format(data.supplement!)} crédits, expirant au renouvellement.</>}
              {" "}Pour un achat ponctuel, contactez Gaia.
            </p>}
            {data.next && data.next.envelope < (data.recurring ?? data.cycle.envelope) && <Notice>
              L’enveloppe récurrente passera à {units.format(data.next.envelope)} crédits le <AdminDate value={data.next.startsOn} />.
              Vous pouvez ajuster les budgets prévus dans « Prochain cycle ».
            </Notice>}
          </div>
        )}
      </section>
      {data?.cycle && <CreditCycle initial={data} revealClass={revealClass} reload={reload} refreshDraft={() => {
        explicitRefresh.current = { dataVersion };
        reload();
      }} explicitRefreshing={loading && explicitRefresh.current !== null}
        loading={loading} refreshFailed={status !== undefined} denyAccess={denyAccess} replaceData={replaceData} />}
      {data?.cycle && data.next && <NextCreditCycle key={data.cycle.id} snapshot={data}
        denyAccess={denyAccess} replaceData={replaceData} reload={reload} loading={loading} />}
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
  denyAccess: (status: 401 | 403) => void;
  replaceData: (data: CreditSnapshot) => void;
}) {
  const [draft, setDraft] = useCreditDraft();
  const pending = draft?.pending ?? false;
  const reason = draft?.reason ?? "";
  const error = draft?.error ?? "";
  const [notice, setNotice] = useState<string>();
  const launcher = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const editing = draft !== null;
  const showRefreshError = refreshFailed && !loading;
  const invalidReason = Boolean(reason && !reason.trim());
  const { cycle, members, byModel, alerts } = snapshot;
  // Revalidation updates the displayed snapshot, never the optimistic-concurrency baseline.
  const { changes, remaining: unallocated } = creditDraftDelta(draft, members, cycle.unallocated);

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
    if (!changes.length) {
      setError("Aucun budget n’a été modifié.");
      return;
    }
    const saving = { ...draft, pending: true, error: "" };
    setDraft(saving);
    let failure = "";
    try {
      const response = await fetch("/api/admin/credits/allocations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: draft.cycleId, allocations: changes, reason: reason.trim() }),
      });
      if (response.status === 401 || response.status === 403) {
        setDraft(null);
        denyAccess(response.status);
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        failure = response.status === 413 ? "Enregistrez moins de budgets à la fois."
          : saveErrors[body.error] ?? "Impossible d’enregistrer les budgets. Réessayez.";
        return;
      }
      replaceData(await response.json());
      setDraft(current => current === saving ? null : current);
      setNotice("Budgets enregistrés");
      requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
    } catch {
      failure = "Impossible de confirmer l’enregistrement. Actualisez les budgets avant de réessayer.";
    } finally {
      setDraft(current => current === saving ? { ...current, pending: false, error: failure } : current);
    }
  }

  return (
    <>
      <section className={`tenant-admin-section${revealClass}`} aria-labelledby="credit-budget-heading">
        <div className="tenant-admin-section-head">
          <div>
            <h2 id="credit-budget-heading">Budgets individuels</h2>
            <p className="secondary" id="credit-budget-help">Vous pouvez redistribuer les crédits non consommés. Les crédits déjà consommés restent imputés au même budget.</p>
          </div>
          {!editing && <div className="tenant-admin-toolbar">
            <AdminRefresh retry={reload} loading={loading} failed={refreshFailed} />
            <ActionButton ref={launcher} variant="secondary" size="md" type="button" isDisabled={loading} onPress={() => {
              setDraft({
                cycleId: cycle.id,
                previousBudgets: {},
                values: {},
                reason: "",
                pending: false,
                error: "",
              });
              setNotice(undefined);
            }}>Modifier les budgets</ActionButton>
          </div>}
        </div>
        <form method="post" aria-labelledby="credit-budget-heading" aria-describedby="credit-budget-help" onSubmit={save}>
          <div className="gaia-table-scroll" role="region" aria-labelledby="credit-budget-heading" tabIndex={0}>
            <table className="gaia-table tenant-credit-table" role="table" aria-labelledby="credit-budget-heading">
              <thead role="rowgroup"><tr role="row">
                <th scope="col" role="columnheader">Membre</th><th scope="col" role="columnheader">Budget</th>
                <th scope="col" role="columnheader">Consommé</th><th scope="col" role="columnheader">Restant</th>
              </tr></thead>
              <tbody role="rowgroup">
                {members.map(({ id, email, budget, consumed }, index) => {
                  const atThreshold = budget > 0 && 5 * consumed >= 4 * budget;
                  const minimumBudget = Math.ceil(consumed);
                  const value = draft?.values[id];
                  const invalidBudget = value !== undefined && (!value.trim() || !Number.isInteger(Number(value))
                    || Number(value) < minimumBudget || Number(value) > cycle.envelope);
                  return <tr key={id} role="row">
                    <th scope="row" role="rowheader">{email}</th>
                    <td role="cell" data-label={editing ? undefined : "Budget"}>
                      {editing ? (
                        <TextField className="gaia-text-field tenant-credit-field" name={`budget-${id}`} type="number"
                          isRequired isReadOnly={pending} isInvalid={invalidBudget} value={value ?? String(budget)} onChange={value => {
                            setDraft(current => current && ({
                              ...current,
                              previousBudgets: id in current.previousBudgets
                                ? current.previousBudgets : { ...current.previousBudgets, [id]: budget },
                              values: { ...current.values, [id]: value },
                              error: "",
                            }));
                          }}>
                          <Label className="gaia-label">Budget en crédits<span className="tenant-credit-sr"> pour {email}</span></Label>
                          <Input ref={index === 0 ? firstField : undefined} className="gaia-input"
                            inputMode="numeric" min={minimumBudget} max={cycle.envelope} step={1} required />
                          <FieldFeedback error={invalidBudget ? `Saisissez un nombre entier entre ${units.format(minimumBudget)} et ${units.format(cycle.envelope)}.` : undefined} />
                        </TextField>
                      ) : units.format(budget)}
                    </td>
                    <td role="cell" data-label="Consommé">
                      <span className="tenant-credit-consumed">
                        {units.format(consumed)}
                        {budget > 0 && <>
                          <meter aria-hidden="true" max={budget} value={consumed}
                            data-threshold={atThreshold || undefined} />
                          <small>({budgetPercent(consumed, budget)})</small>
                          {atThreshold && <Pictogram name="alerte" className="tenant-credit-threshold" />}
                        </>}
                      </span>
                    </td>
                    <td role="cell" data-label="Restant">{units.format(budget - consumed)}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          {editing && (
            <div className="tenant-credit-edit">
              <p className="secondary">{unallocated < 0
                ? `Crédits à libérer avant de pouvoir répartir ces budgets : ${units.format(-unallocated)}.`
                : `Crédits non attribués après modification : ${units.format(unallocated)}.`}</p>
              <TextField className="gaia-text-field tenant-credit-field tenant-credit-reason" name="reason"
                isRequired isReadOnly={pending} isInvalid={invalidReason} value={reason} onChange={value => {
                  setDraft(current => current && ({ ...current, reason: value, error: "" }));
                }}>
                <Label className="gaia-label">Motif de la modification (obligatoire)</Label>
                <Input className="gaia-input" required maxLength={160} pattern={".*\\S.*"} />
                <FieldFeedback error={invalidReason ? "Indiquez un motif." : undefined} description="160 caractères au maximum. Indiquez le motif budgétaire sans données privées." />
              </TextField>
              {error && <div ref={errorSummary} tabIndex={-1}><Notice error>{error}</Notice></div>}
              <div className="tenant-admin-toolbar">
                <RefreshButton aria-label="Actualiser les budgets" onPress={refreshDraft}
                  isDisabled={pending || loading && !explicitRefreshing} isPending={explicitRefreshing} />
                <ActionButton variant="secondary" size="md" type="button" isDisabled={pending} onPress={() => {
                  setDraft(null);
                  requestAnimationFrame(() => launcher.current?.focus());
                }}>Annuler</ActionButton>
                <ActionButton variant="primary" size="md" type="submit"
                  isDisabled={loading && !pending} isPending={pending} pendingLabel="Enregistrement…">
                  Enregistrer les budgets
                </ActionButton>
              </div>
              {refreshFailed && (
                <div className="tenant-admin-toolbar">
                  <p className="secondary">Échec de lecture : réessayer sans effacer le brouillon.</p>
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
                <span>{percent.format(cycle.consumed ? consumed / cycle.consumed : 0)}</span>
                <small>{units.format(consumed)} {consumed === 1 ? "crédit" : "crédits"}</small></dd></div>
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

function NextCreditCycle({ snapshot, denyAccess, replaceData, reload, loading }: {
  snapshot: CreditSnapshot;
  denyAccess: (status: 401 | 403) => void;
  replaceData: (data: CreditSnapshot) => void;
  reload: () => void;
  loading: boolean;
}) {
  const next = snapshot.next!;
  const [draft, setDraft] = useNextCreditDraft();
  const reason = draft?.reason ?? "";
  const pending = draft?.pending ?? false;
  const [message, setMessage] = useState("");
  const { changes, remaining } = creditDraftDelta(draft, next.members, next.envelope - next.allocated);
  const invalidBudget = (value: string) => !value.trim() || !Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > next.envelope;
  const invalidReason = Boolean(reason && !reason.trim());

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || loading || !draft || !changes.length) return;
    if (!reason.trim() || Object.values(draft.values).some(invalidBudget) || remaining < 0) {
      setDraft(current => current && ({ ...current, error: "Vérifiez les budgets et le motif avant d’enregistrer." }));
      return;
    }
    const saving = { ...draft, pending: true, error: "" };
    setDraft(saving);
    setMessage("");
    let failure = "";
    try {
      const response = await fetch("/api/admin/credits/next-allocations", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: draft.cycleId, allocations: changes, reason: reason.trim() }),
      });
      if (response.status === 401 || response.status === 403) {
        setDraft(null);
        denyAccess(response.status);
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        failure = saveErrors[body.error] ?? "Impossible d’enregistrer les budgets du prochain cycle.";
        return;
      }
      replaceData(await response.json());
      setDraft(current => current === saving ? null : current);
      setMessage("Budgets du prochain cycle enregistrés.");
    } catch {
      failure = "Enregistrement non confirmé. Actualisez les budgets avant de réessayer.";
    } finally { setDraft(current => current === saving ? { ...current, pending: false, error: failure } : current); }
  }

  return <section className="tenant-admin-section" aria-labelledby="next-credit-heading">
    <div className="tenant-admin-section-head">
      <div>
        <h2 id="next-credit-heading">Prochain cycle</h2>
        <p className="secondary">Du <AdminDate value={next.startsOn} /> au <AdminDate value={next.endsOn} />.
          Les crédits non consommés et les suppléments ponctuels ne sont pas reportés.</p>
      </div>
      {!draft && <ActionButton variant="secondary" size="md" isDisabled={loading} onPress={() => {
        setDraft({ cycleId: snapshot.cycle.id, previousBudgets: {}, values: {}, reason: "", pending: false, error: "" }); setMessage("");
      }}>Modifier les budgets du prochain cycle</ActionButton>}
    </div>
    <dl className="tenant-credit-totals">
      <div><dt>Enveloppe au renouvellement</dt><dd>{units.format(next.envelope)}</dd></div>
      <div><dt>Budgets prévus</dt><dd>{units.format(next.allocated)}</dd></div>
      <div><dt>Crédits à répartir</dt><dd>{units.format(next.envelope - next.allocated)}</dd></div>
    </dl>
    <form action="/api/admin/credits/next-allocations" method="post" aria-labelledby="next-credit-heading" onSubmit={save}>
      <div className="gaia-table-scroll" role="region" aria-label="Tableau des budgets au renouvellement" tabIndex={0}>
        <table className="gaia-table tenant-credit-table" aria-labelledby="next-credit-heading">
          <thead><tr><th scope="col">Membre</th><th scope="col">Budget au renouvellement</th></tr></thead>
          <tbody>{next.members.map(({ id, email, budget }) => <tr key={id}>
            <th scope="row">{email}</th>
            <td data-label={draft ? undefined : "Budget au renouvellement"}>{draft ? <TextField className="gaia-text-field tenant-credit-field" name={`next-budget-${id}`} type="number" isRequired isReadOnly={pending}
              value={draft.values[id] ?? String(budget)} isInvalid={id in draft.values && invalidBudget(draft.values[id])} onChange={value => {
                setDraft(current => current && ({
                  ...current,
                  previousBudgets: id in current.previousBudgets ? current.previousBudgets : { ...current.previousBudgets, [id]: budget },
                  values: { ...current.values, [id]: value },
                  error: "",
                }));
              }}>
              <Label className="gaia-label">Budget en crédits<span className="tenant-credit-sr"> pour {email}</span></Label>
              <Input className="gaia-input" inputMode="numeric" min={0} max={next.envelope} step={1} required />
              <FieldFeedback error={id in draft.values && invalidBudget(draft.values[id]) ? `Saisissez un nombre entier entre 0 et ${units.format(next.envelope)}.` : undefined} />
            </TextField> : units.format(budget)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {draft && <div className="tenant-credit-edit">
        <p className="secondary">{remaining < 0
          ? `Crédits à libérer dans le prochain cycle : ${units.format(-remaining)}.`
          : `Crédits non attribués après modification : ${units.format(remaining)}.`}</p>
        <TextField className="gaia-text-field tenant-credit-field tenant-credit-reason" name="reason" value={reason} isRequired isReadOnly={pending} isInvalid={invalidReason}
          onChange={value => setDraft(current => current && ({ ...current, reason: value, error: "" }))}>
          <Label className="gaia-label">Motif de la modification (obligatoire)</Label>
          <Input className="gaia-input" required maxLength={160} pattern={".*\\S.*"} />
          <FieldFeedback error={invalidReason ? "Indiquez un motif." : undefined} description="160 caractères au maximum. Indiquez le motif budgétaire sans données privées." />
        </TextField>
        {draft.error && <Notice error>{draft.error}</Notice>}
        <div className="tenant-admin-dialog-actions">
          <ActionButton variant="secondary" size="md" isDisabled={pending} onPress={() => {
            setDraft(null); setMessage(""); reload();
          }}>Annuler</ActionButton>
          <ActionButton variant="primary" size="md" type="submit" isPending={pending}
            isDisabled={loading || !changes.length} pendingLabel="Enregistrement…">Enregistrer les budgets du prochain cycle</ActionButton>
        </div>
      </div>}
    </form>
    <ActionToast title={message || undefined} onDismiss={() => setMessage("")} />
  </section>;
}
