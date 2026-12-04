'use client';

import { ActionButton, ActionToast, FieldFeedback, Notice, RefreshButton } from '@gaia/ui';
import { Button, Checkbox, Input, Label, ListBox, ListBoxItem, Popover, Radio, RadioGroup, Select, SelectValue, TextArea, TextField } from 'react-aria-components';
import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { ProviderCatalogue, CatalogueEntry } from '../../../../src/model-catalogue';

export function CatalogueEditor({ slug, csrf, catalogue }: { slug: string; csrf: string; catalogue?: ProviderCatalogue }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string>();
  const [refreshing, startTransition] = useTransition();
  const [refreshVersion, setRefreshVersion] = useState(0);
  function refresh() {
    if (refreshing) return;
    startTransition(() => { router.refresh(); setRefreshVersion(version => version + 1); });
  }
  return <>
    {catalogue ? <CatalogueForm key={`${catalogue.revision}:${refreshVersion}`} slug={slug} csrf={csrf}
      catalogue={catalogue} refreshing={refreshing} refresh={refresh} onSuccess={() => { setNotice('Catalogue approuvé.'); refresh(); }} /> :
      <div role="status"><Notice error>Catalogue indisponible.</Notice><ActionButton isPending={refreshing} onPress={refresh}>Réessayer</ActionButton></div>}
    <ActionToast title={notice} onDismiss={() => setNotice(undefined)} />
  </>;
}

function CatalogueForm({ slug, csrf, catalogue, refreshing, refresh, onSuccess }: {
  slug: string; csrf: string; catalogue: ProviderCatalogue; refreshing: boolean; refresh: () => void; onSuccess: () => void;
}) {
  const [models, setModels] = useState(catalogue.models);
  const [defaultId, setDefaultId] = useState(catalogue.models.find(model => model.name === catalogue.defaultName)?.id ?? '');
  const [fallbackIds, setFallbackIds] = useState((catalogue.fallbackNames ?? []).flatMap(name => catalogue.models.find(model => model.name === name)?.id ?? []));
  const [condensation, setCondensation] = useState(Boolean(catalogue.condensationRoute && catalogue.condensationFingerprint === catalogue.condensationRoute.fingerprint));
  const [approve, setApprove] = useState(false);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const disabled = pending || uncertain || refreshing;
  const { routes } = catalogue;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/catalogue`;
  const defaultModel = models.find(model => model.id === defaultId);
  const duplicate = (model: CatalogueEntry) => model.name.trim() !== '' && models.some(other => other.id !== model.id && other.name.trim().toLocaleLowerCase('fr') === model.name.trim().toLocaleLowerCase('fr'));
  const canApprove = (!models.length || defaultModel) &&
    models.every(model => !duplicate(model) && model.name.trim() && model.description.trim() && routes.some(route => route.id === model.routeId && route.fingerprint === model.fingerprint));

  function update(id: string, patch: Partial<CatalogueEntry>) {
    setModels(current => current.map(model => model.id === id ? { ...model, ...patch } : model));
    setApprove(false);
  }
  function add() {
    const route = routes[0];
    if (!route) return;
    const id = crypto.randomUUID();
    setModels(current => [...current, { id, name: '', description: '', routeId: route.id, fingerprint: route.fingerprint }]);
    if (!models.length) setDefaultId(id);
    setApprove(false);
  }
  function remove(id: string) {
    const remaining = models.filter(model => model.id !== id);
    setModels(remaining);
    setFallbackIds(ids => ids.filter(candidate => candidate !== id));
    if (id === defaultId) setDefaultId(remaining[0]?.id ?? '');
    setApprove(false);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !approve || !canApprove) return;
    const body = new URLSearchParams({ csrf, revision: catalogue.revision, defaultName: defaultModel?.name.trim() ?? '', approve: 'yes',
      models: JSON.stringify(models.map(({ name, description, routeId, fingerprint }) => ({ name: name.trim(), description: description.trim(), routeId, fingerprint }))),
      fallbackNames: JSON.stringify(fallbackIds.map(id => models.find(model => model.id === id)!.name.trim())),
      condensationFingerprint: condensation ? catalogue.condensationRoute!.fingerprint : '' });
    setPending(true);
    setMessage('');
    try {
      const response = await fetch(action, { method: 'POST', body });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (!response.ok) { setMessage(await response.text() || 'Approbation refusée. Actualisez le catalogue.'); setUncertain(true); return; }
      setUncertain(true);
      onSuccess();
    } catch { setMessage('Approbation non confirmée. Actualisez le catalogue avant de réessayer.'); setUncertain(true); }
    finally { setPending(false); }
  }

  return <form className="provider-catalogue-form" aria-labelledby="catalogue-heading" onSubmit={save}>
    <h3 id="catalogue-heading">Modèles accessibles aux collaborateurs</h3>
    <p>Seules les routes qualifiées pour cet environnement peuvent être activées. Les droits et les outils restent identiques. Les réponses précédentes conservent leur modèle et leur tarif.</p>
    {catalogue.approvedAt && <p className="branding-note">Dernière approbation : {new Date(catalogue.approvedAt).toLocaleString('fr-CH')} ({catalogue.approvedBy})</p>}
    {!routes.length && <Notice>Aucune route qualifiée pour cet environnement. Le catalogue actif est vide.</Notice>}
    {models.map((model, index) => {
      const route = routes.find(route => route.id === model.routeId && route.fingerprint === model.fingerprint);
      return <fieldset key={model.id} className="provider-catalogue-entry" disabled={disabled}>
        <legend>Modèle {index + 1}</legend>
        <TextField className="gaia-text-field" value={model.name} onChange={name => update(model.id, { name })} isRequired isDisabled={disabled} isInvalid={duplicate(model)}><Label className="gaia-label">Nom affiché</Label><Input className="gaia-input" maxLength={120} /><FieldFeedback error={duplicate(model) ? 'Ce nom est déjà utilisé par un autre modèle.' : undefined} /></TextField>
        <TextField className="gaia-text-field" value={model.description} onChange={description => update(model.id, { description })} isRequired isDisabled={disabled}><Label className="gaia-label">Description</Label><TextArea className="gaia-input" maxLength={300} /></TextField>
        <Select value={route?.id ?? null} onChange={id => { const selected = routes.find(candidate => candidate.id === id); if (selected) update(model.id, { routeId: selected.id, fingerprint: selected.fingerprint }); }} isDisabled={disabled || !routes.length} placeholder="Choisir une route">
          <Label className="gaia-label">Route approuvable</Label>
          <Button className="provider-control provider-control-outline"><SelectValue>{route?.model ?? 'Route inactive ou épingle obsolète'}</SelectValue><span aria-hidden="true"> ▾</span></Button>
          <Popover className="provider-catalogue-popover"><ListBox items={routes}>{item => <ListBoxItem id={item.id} textValue={item.model}>{item.model} — {item.gateway}/{item.provider}</ListBoxItem>}</ListBox></Popover>
        </Select>
        {route && <p className="branding-note">{route.gateway}/{route.provider} · Coût relatif : {route.inputCredits} / {route.outputCredits} crédits par jeton (entrée / sortie) · Limite de texte Gaia : {Math.round(route.contextBytes / 1024)} Kio</p>}
        {!route && <p>Cette route ne peut pas être utilisée. Retirez ce modèle ou choisissez une nouvelle route qualifiée.</p>}
        <Button className="provider-control provider-control-outline" onPress={() => remove(model.id)} isDisabled={disabled}>Retirer le modèle {index + 1}</Button>
      </fieldset>;
    })}
    <Button className="provider-control provider-control-outline" onPress={add} isDisabled={disabled || !routes.length || models.length >= 20}>Ajouter un modèle</Button>
    {!!models.length && <RadioGroup value={defaultId} onChange={id => { setDefaultId(id); setApprove(false); }} isDisabled={disabled}>
      <Label className="gaia-label">Modèle par défaut</Label>
      {models.map((model, index) => <Radio key={model.id} value={model.id}>{model.name.trim() || `Modèle ${index + 1}`}</Radio>)}
    </RadioGroup>}
    <fieldset className="provider-catalogue-entry" disabled={disabled}>
      <legend>Secours conversationnel (ordre de priorité)</legend>
      <p>Une seule tentative sur une route distincte compatible, avant appel ou sur refus certain avant inférence. Sans secours admissible, le brouillon reste disponible.</p>
      {models.map((model, index) => <Checkbox key={model.id} isDisabled={disabled} isSelected={fallbackIds.includes(model.id)} onChange={checked => {
        setFallbackIds(ids => checked ? [...ids, model.id] : ids.filter(id => id !== model.id)); setApprove(false);
      }}>{model.name.trim() || `Modèle ${index + 1}`}</Checkbox>)}
      <ol>{fallbackIds.map((id, index) => <li key={id}>{models.find(model => model.id === id)?.name || 'Modèle sans nom'} <Button type="button" className="provider-control provider-control-outline" isDisabled={disabled || index === 0} aria-label={`Remonter le secours ${index + 1}`} onPress={() => {
        setFallbackIds(ids => { const next = [...ids]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; }); setApprove(false);
      }}>↑</Button></li>)}</ol>
    </fieldset>
    {catalogue.condensationRoute && <Checkbox isSelected={condensation} onChange={checked => { setCondensation(checked); setApprove(false); }} isDisabled={disabled}>
      Approuver la condensation Mastra : {catalogue.condensationRoute.model} · {catalogue.condensationRoute.provider} · {catalogue.condensationRoute.inputCredits} / {catalogue.condensationRoute.outputCredits} crédits par jeton, sans secours automatique.
    </Checkbox>}
    <Checkbox isSelected={approve} onChange={setApprove} isDisabled={disabled || !canApprove}>J’approuve explicitement ces noms, leurs routes et leurs tarifs, y compris les réattributions de noms existants.</Checkbox>
    <ActionButton className="provider-control provider-control-primary" type="submit" isPending={pending} isDisabled={uncertain || !approve || !canApprove} pendingLabel="Approbation…">Approuver le catalogue</ActionButton>
    {message && <div role="status"><Notice>{message}</Notice></div>}
    <RefreshButton aria-label="Actualiser le catalogue" isPending={refreshing} isDisabled={pending} onPress={refresh} />
  </form>;
}
