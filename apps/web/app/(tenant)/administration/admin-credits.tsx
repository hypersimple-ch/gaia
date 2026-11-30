"use client";

import { Notice, Pictogram } from "@gaia/ui";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CreditAlert } from "../../../lib/backend";
import { CreditNotices } from "../credit-notice";
import { AdminDate, AdminFeedback, AdminLoadError, useAdminData } from "./admin-data";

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
  const { data, loading, status, reload } = useAdminData<CreditSnapshot | { cycle: null; alerts: CreditAlert[] }>("credits");
  if (loading) return <p className="secondary" role="status">Chargement des crédits…</p>;
  if (status !== undefined) return <AdminLoadError status={status} retry={reload} />;
  if (!data?.cycle) return (
    <section className="tenant-admin-section">
      <h2>Enveloppe de crédits IA</h2>
      <p className="secondary">Aucun cycle de crédits n’est en cours. Contactez Gaia pour configurer votre enveloppe.</p>
      {data && <CreditNotices alerts={data.alerts} scope="company" />}
    </section>
  );
  return <CreditCycle initial={data} reload={reload} />;
}

function CreditCycle({ initial, reload }: { initial: CreditSnapshot; reload: () => void }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const clearNotice = useCallback(() => setNotice(""), []);
  const launcher = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const editing = draft !== null;
  const { cycle, members, byModel, alerts } = snapshot;
  const changes = draft ? members.flatMap(({ id, budget }) => {
    const value = draft[id];
    return value === undefined || value.trim() === "" || Number(value) === budget
      ? [] : [{ memberId: id, previousBudget: budget, budget: Number(value) }];
  }) : [];
  const unallocated = changes.reduce((balance, { budget, previousBudget }) => balance - budget + previousBudget, cycle.unallocated);

  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing]);
  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !editing) return;
    if (!changes.length) {
      setError("Aucun budget n’a été modifié.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/credits/allocations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: cycle.id, allocations: changes, reason: reason.trim() }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setError(response.status === 401 ? "Votre session a expiré. Reconnectez-vous avant d’enregistrer."
          : response.status === 403 ? "Vous n’avez plus le droit de modifier les budgets."
          : response.status === 413 ? "Enregistrez moins de budgets à la fois."
          : saveErrors[body.error] ?? "Impossible d’enregistrer les budgets. Réessayez.");
        return;
      }
      setSnapshot(await response.json());
      setDraft(null);
      setNotice("Budgets enregistrés.");
      requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
    } catch {
      setError("Impossible de confirmer l’enregistrement. Actualisez les budgets avant de réessayer.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="tenant-credit-dashboard">
      <section className="tenant-admin-section" aria-labelledby="credit-cycle-heading">
        <h2 id="credit-cycle-heading">Enveloppe de crédits IA</h2>
        <p className="secondary">Début du cycle : <AdminDate value={cycle.startsOn} />.
          Fin du cycle : <AdminDate value={cycle.endsOn} />.</p>
        <dl className="tenant-credit-totals">
          <div><dt>Enveloppe du cycle</dt><dd>{units.format(cycle.envelope)}</dd></div>
          <div><dt>Crédits attribués</dt><dd>{units.format(cycle.allocated)}</dd></div>
          <div><dt>Crédits non attribués</dt><dd>{units.format(cycle.unallocated)}</dd></div>
          <div><dt>Crédits consommés</dt><dd>{units.format(cycle.consumed)} <small>{cycle.envelope ? budgetPercent(cycle.consumed, cycle.envelope) : "—"}</small></dd></div>
        </dl>
        <CreditNotices alerts={alerts} scope="company" />
      </section>

      <section className="tenant-admin-section" aria-labelledby="credit-budget-heading">
        <div className="tenant-admin-section-head">
          <div>
            <h2 id="credit-budget-heading">Budgets individuels</h2>
            <p className="secondary" id="credit-budget-help">Vous pouvez redistribuer les crédits non consommés. Les crédits déjà consommés restent imputés au même budget.</p>
          </div>
          {!editing && <button ref={launcher} className="gaia-modal-button" type="button" onClick={() => {
            setDraft({});
            setReason("");
            clearNotice();
          }}>Modifier les budgets</button>}
        </div>
        <form method="post" aria-labelledby="credit-budget-heading" aria-describedby="credit-budget-help" onSubmit={save}>
          <div className="tenant-admin-table-scroll" role="region" aria-labelledby="credit-budget-heading" tabIndex={0}>
            <table className="tenant-admin-table tenant-credit-table" role="table" aria-labelledby="credit-budget-heading">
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
                            required readOnly={pending} value={draft[id] ?? String(budget)} onChange={(event) => {
                              const value = event.currentTarget.value;
                              setDraft((current) => ({ ...current, [id]: value }));
                              if (error) setError("");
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
                    setReason(event.currentTarget.value);
                    if (error) setError("");
                  }} />
                <p className="secondary" id="budget-reason-help">160 caractères au maximum. Indiquez le motif budgétaire sans données privées.</p>
              </div>
              {error && <div ref={errorSummary} tabIndex={-1}><Notice error>{error}</Notice></div>}
              <div className="tenant-admin-dialog-actions">
                {error && <button className="gaia-modal-button" type="button" onClick={reload}>Actualiser les budgets</button>}
                <button className="gaia-modal-button" type="button" disabled={pending} onClick={() => {
                  setDraft(null);
                  setError("");
                  requestAnimationFrame(() => launcher.current?.focus());
                }}>Annuler</button>
                <button className="gaia-modal-button gaia-modal-button--primary" type="submit" disabled={pending}>
                  {pending ? "Enregistrement…" : "Enregistrer les budgets"}
                </button>
              </div>
            </div>
          )}
        </form>
      </section>

      <section className="tenant-admin-section" aria-labelledby="credit-model-heading">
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
      <AdminFeedback message={notice} onExpire={clearNotice} />
    </div>
  );
}
