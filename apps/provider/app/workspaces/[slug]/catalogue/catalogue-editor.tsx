'use client';

import { ActionButton, ActionToast, Button, Checkbox, FieldFeedback, GaiaInfoButton, Input, Label, ListBox, ListBoxItem, Notice, Pictogram, Popover, Radio, RadioGroup, RefreshButton, Select, SelectValue, TextArea, TextField } from '@gaia/ui';
import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { ProviderCatalogue, CatalogueEntry } from '../../../../src/model-catalogue';

export function CatalogueEditor({ slug, csrf, catalogue }: { slug: string; csrf: string; catalogue?: ProviderCatalogue }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string>();
  const [refreshing, startTransition] = useTransition();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [lastRead, setLastRead] = useState({ slug, catalogue });
  if (catalogue && (lastRead.slug !== slug || lastRead.catalogue !== catalogue)) setLastRead({ slug, catalogue });
  const available = catalogue ?? (lastRead.slug === slug ? lastRead.catalogue : undefined);
  function refresh() {
    if (refreshing) return;
    startTransition(() => { router.refresh(); setRefreshVersion(version => version + 1); });
  }
  return <>
    {available ? <>
      {!catalogue && <div className="provider-read-failure"><Notice error>Impossible d’actualiser le catalogue. Les dernières données disponibles sont affichées.</Notice></div>}
      <CatalogueForm key={`${available.revision}:${refreshVersion}`} slug={slug} csrf={csrf}
        catalogue={available} readFailed={!catalogue} refreshing={refreshing} refresh={refresh} onSuccess={() => { setNotice('Catalogue approuvé.'); refresh(); }} />
    </> : <div className="provider-read-failure"><Notice error>Catalogue indisponible.</Notice><ActionButton size="sm" isPending={refreshing} onPress={refresh}>Réessayer</ActionButton></div>}
    <ActionToast title={notice} onDismiss={() => setNotice(undefined)} />
  </>;
}

function CatalogueForm({ slug, csrf, catalogue, readFailed, refreshing, refresh, onSuccess }: {
  slug: string; csrf: string; catalogue: ProviderCatalogue; readFailed: boolean; refreshing: boolean; refresh: () => void; onSuccess: () => void;
}) {
  const [models, setModels] = useState(catalogue.models);
  const [defaultId, setDefaultId] = useState(catalogue.models.find(model => model.name === catalogue.defaultName)?.id ?? '');
  const [fallbackIds, setFallbackIds] = useState((catalogue.fallbackNames ?? []).flatMap(name => catalogue.models.find(model => model.name === name)?.id ?? []));
  const [condensation, setCondensation] = useState(Boolean(catalogue.condensationRoute && catalogue.condensationFingerprint === catalogue.condensationRoute.fingerprint));
  const [approve, setApprove] = useState(false);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const disabled = pending || uncertain || refreshing || readFailed;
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

  return <form className="gaia-form provider-catalogue-form" aria-labelledby="catalogue-heading" onSubmit={save}>
    <div className="gaia-heading-info">
      <h3 id="catalogue-heading">Modèles accessibles aux collaborateurs</h3>
      <GaiaInfoButton label="Informations sur les modèles accessibles">
        <p>Seules les routes qualifiées pour cet environnement peuvent être activées. Les droits et les outils restent identiques. Les réponses précédentes conservent leur modèle et leur tarif.</p>
      </GaiaInfoButton>
    </div>
    {catalogue.approvedAt && <p className="branding-note">Dernière approbation : {new Date(catalogue.approvedAt).toLocaleString('fr-CH')} ({catalogue.approvedBy})</p>}
    {!routes.length && <p className="notice" role="status"><Pictogram name="info" className="notice-icon" /><span>Aucune route qualifiée pour cet environnement. Le catalogue actif est vide.</span></p>}
    {models.map((model, index) => {
      const route = routes.find(route => route.id === model.routeId && route.fingerprint === model.fingerprint);
      return <fieldset key={model.id} className="provider-catalogue-entry" disabled={disabled}>
        <legend>Modèle {index + 1}</legend>
        <TextField className="gaia-text-field" value={model.name} onChange={name => update(model.id, { name })} isRequired isDisabled={disabled} isInvalid={duplicate(model)}><Label className="gaia-label">Nom affiché</Label><Input className="gaia-input" maxLength={120} /><FieldFeedback reserveLine error={duplicate(model) ? 'Ce nom est déjà utilisé par un autre modèle.' : undefined} /></TextField>
        <TextField className="gaia-text-field" value={model.description} onChange={description => update(model.id, { description })} isRequired isDisabled={disabled}><Label className="gaia-label">Description</Label><TextArea className="gaia-input" maxLength={300} /></TextField>
        <Select value={route?.id ?? null} onChange={id => { const selected = routes.find(candidate => candidate.id === id); if (selected) update(model.id, { routeId: selected.id, fingerprint: selected.fingerprint }); }} isDisabled={disabled || !routes.length} placeholder="Choisir une route">
          <Label className="gaia-label">Route approuvable</Label>
          <Button className="gaia-button provider-control provider-control-outline catalogue-route-trigger"><SelectValue>{route?.model ?? 'Route inactive ou épingle obsolète'}</SelectValue><Pictogram name="chevron" /></Button>
          <Popover className="provider-select-popover"><ListBox items={routes}>{item => <ListBoxItem id={item.id} textValue={item.model}>{item.model} — {item.gateway}/{item.provider}</ListBoxItem>}</ListBox></Popover>
        </Select>
        {route && <p className="branding-note">{route.gateway}/{route.provider} · Coût relatif : {route.inputCredits} / {route.outputCredits} crédits par jeton (entrée / sortie) · Limite de texte Gaia : {Math.round(route.contextBytes / 1024)} Kio</p>}
        {!route && <p>Cette route ne peut pas être utilisée. Retirez ce modèle ou choisissez une nouvelle route qualifiée.</p>}
        <ActionButton type="button" size="sm" className="catalogue-entry-remove" onPress={() => remove(model.id)} isDisabled={disabled}>Retirer le modèle {index + 1}</ActionButton>
      </fieldset>;
    })}
    <ActionButton type="button" size="sm" className="catalogue-add" onPress={add} isDisabled={disabled || !routes.length || models.length >= 20}><Pictogram name="plus" />Ajouter un modèle</ActionButton>
    {!!models.length && <RadioGroup value={defaultId} onChange={id => { setDefaultId(id); setApprove(false); }} isDisabled={disabled}>
      <Label className="gaia-label">Modèle par défaut</Label>
      {models.map((model, index) => <Radio key={model.id} value={model.id}>{model.name.trim() || `Modèle ${index + 1}`}</Radio>)}
    </RadioGroup>}
    <fieldset className="provider-catalogue-entry" disabled={disabled}>
      <legend>
        <span className="gaia-heading-info">
          <span>Secours conversationnel (ordre de priorité)</span>
          <GaiaInfoButton label="Informations sur le secours conversationnel">
            <p>Une seule tentative sur une route distincte compatible, avant appel ou sur refus certain avant inférence. Sans secours admissible, le brouillon reste disponible.</p>
          </GaiaInfoButton>
        </span>
      </legend>
      {models.map((model, index) => <Checkbox key={model.id} className="gaia-checkbox" isDisabled={disabled} isSelected={fallbackIds.includes(model.id)} onChange={checked => {
        setFallbackIds(ids => checked ? [...ids, model.id] : ids.filter(id => id !== model.id)); setApprove(false);
      }}><span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span><span>{model.name.trim() || `Modèle ${index + 1}`}</span></Checkbox>)}
      <ol className="catalogue-fallback-order">{fallbackIds.map((id, index) => <li key={id}><span>{models.find(model => model.id === id)?.name || 'Modèle sans nom'}</span><Button type="button" className="gaia-button gaia-icon-button provider-control-outline" isDisabled={disabled || index === 0} aria-label={`Remonter le secours ${index + 1}`} onPress={() => {
        setFallbackIds(ids => { const next = [...ids]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; }); setApprove(false);
      }}><Pictogram name="haut" /></Button></li>)}</ol>
    </fieldset>
    {catalogue.condensationRoute && <Checkbox className="gaia-checkbox" isSelected={condensation} onChange={checked => { setCondensation(checked); setApprove(false); }} isDisabled={disabled}>
      <span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span>
      <span>Approuver la condensation Mastra : {catalogue.condensationRoute.model} · {catalogue.condensationRoute.provider} · {catalogue.condensationRoute.inputCredits} / {catalogue.condensationRoute.outputCredits} crédits par jeton, sans secours automatique.</span>
    </Checkbox>}
    <Checkbox className="gaia-checkbox" isSelected={approve} onChange={setApprove} isDisabled={disabled || !canApprove}><span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span><span>J’approuve explicitement ces noms, leurs routes et leurs tarifs, y compris les réattributions de noms existants.</span></Checkbox>
    <div className="provider-form-actions">
      <ActionButton variant="primary" type="submit" isPending={pending} isDisabled={uncertain || !approve || !canApprove || refreshing || readFailed} pendingLabel="Approbation…">Approuver le catalogue</ActionButton>
      <RefreshButton aria-label={readFailed ? 'Réessayer' : 'Actualiser le catalogue'} isPending={refreshing} isDisabled={pending} onPress={refresh} />
    </div>
    {message && <Notice error>{message}</Notice>}
  </form>;
}
