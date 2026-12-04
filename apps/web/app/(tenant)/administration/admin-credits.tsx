"use client";

import { Button, Spinner } from "@heroui/react";
import { ActionToast, Notice, Pictogram } from "@gaia/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CreditAlert } from "../../../lib/backend";
import { CreditNotices } from "../credit-notice";
import { AdminDate, AdminLoadError, AdminRefresh, AdminSkeleton, adminRefreshError, useAdminData } from "./admin-data";
import { useCreditDraft } from "./admin-credit-draft";

const units = new Intl.NumberFormat("fr-CH");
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
  const { cycle, members, byModel, alerts } = snapshot;
  // Revalidation updates the displayed snapshot, never the optimistic-concurrency baseline.
  const changes = draft ? Object.entries(draft.values).flatMap(([memberId, value]) => {
    const previousBudget = draft.previousBudgets[memberId];
    return value.trim() === "" || Number(value) === previousBudget
      ? [] : [{ memberId, previousBudget, budget: Number(value) }];
  }) : [];
  const unallocated = changes.reduce((balance, { memberId, budget, previousBudget }) =>
    balance - budget + (members.find(member => member.id === memberId)?.budget ?? previousBudget), cycle.unallocated);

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
            <button ref={launcher} className="gaia-modal-button" type="button" disabled={loading} onClick={() => {
              setDraft({
                cycleId: cycle.id,
                previousBudgets: {},
                values: {},
                reason: "",
                pending: false,
                error: "",
              });
              setNotice(undefined);
            }}>Modifier les budgets</button>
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
                  return <tr key={id} role="row">
                    <th scope="row" role="rowheader">{email}</th>
                    <td role="cell" data-label={editing ? undefined : "Budget"}>
                      {editing ? (
                        <div className="tenant-credit-field">
                          <label htmlFor={`budget-${id}`}>Budget en crédits<span className="tenant-credit-sr"> pour {email}</span></label>
                          <input ref={index === 0 ? firstField : undefined} id={`budget-${id}`} name={`budget-${id}`}
                            className="input" type="number" inputMode="numeric" min={consumed} max={cycle.envelope} step={1}
                            required readOnly={pending} value={draft.values[id] ?? String(budget)} onChange={(event) => {
                              const value = event.currentTarget.value;
                              setDraft(current => current && ({
                                ...current,
                                previousBudgets: id in current.previousBudgets
                                  ? current.previousBudgets : { ...current.previousBudgets, [id]: budget },
                                values: { ...current.values, [id]: value },
                                error: "",
                              }));
                            }} />
                        </div>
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
              <div className="tenant-credit-field tenant-credit-reason">
                <label htmlFor="budget-reason">Motif de la modification (obligatoire)</label>
                <input id="budget-reason" name="reason" className="input" type="text" maxLength={160}
                  required pattern={".*\\S.*"} aria-describedby="budget-reason-help"
                  readOnly={pending} value={reason} onChange={(event) => {
                    const value = event.currentTarget.value;
                    setDraft(current => current && ({ ...current, reason: value, error: "" }));
                  }} />
                <p className="secondary" id="budget-reason-help">160 caractères au maximum. Indiquez le motif budgétaire sans données privées.</p>
              </div>
              {error && <div ref={errorSummary} tabIndex={-1}><Notice error>{error}</Notice></div>}
              <div className="tenant-admin-dialog-actions">
                <Button variant="ghost" isIconOnly type="button" className="gaia-refresh" aria-label="Actualiser les budgets"
                  onPress={refreshDraft} isDisabled={pending || loading && !explicitRefreshing} isPending={explicitRefreshing}>
                  {explicitRefreshing ? <Spinner size="sm" color="current" /> : <Pictogram name="refaire" />}
                </Button>
                <button className="gaia-modal-button" type="button" disabled={pending} onClick={() => {
                  setDraft(null);
                  requestAnimationFrame(() => launcher.current?.focus());
                }}>Annuler</button>
                <button className="gaia-modal-button gaia-modal-button--primary" type="submit" disabled={pending || loading}>
                  {pending ? "Enregistrement…" : "Enregistrer les budgets"}
                </button>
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
              <div key={model}><dt title={model}>{model}</dt><dd>{units.format(consumed)} {consumed === 1 ? "crédit" : "crédits"}
                <small>{percent.format(consumed / cycle.consumed)}</small></dd></div>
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
