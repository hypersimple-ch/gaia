"use client";

import { useEffect, useRef, useState } from 'react';
import { ActionButton, Button, Label, ListBox, ListBoxItem, Pictogram, Popover, RefreshButton, Select, SelectValue } from '@gaia/ui';
import './model-picker.css';
import { sessionFetch } from '../../lib/session-fetch';

type CatalogueModel = { id: string; name: string; description: string; default: boolean; relativeCost: string; costUnit?: 'token' | 'million' };
export type AnswerModel = { name: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number; inputCreditsPerMillion?: number; outputCreditsPerMillion?: number };

export function useModelCatalogue() {
  const [models, setModels] = useState<CatalogueModel[]>([]);
  const [selection, setSelection] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  async function refresh(resetDefault = false) {
    setRefreshing(true);
    try {
      const response = await sessionFetch('/api/chat/models');
      if (!response.ok) throw new Error();
      const next: CatalogueModel[] = (await response.json()).models;
      setModels(next);
      setFailed(false);
      // Never choose a different engine on behalf of a collaborator whose prior choice was withdrawn.
      setSelection(current => resetDefault ? next.find(model => model.default)?.id : current ?? next.find(model => model.default)?.id);
    } catch { setFailed(true); }
    finally { setLoaded(true); setRefreshing(false); }
  }
  useEffect(() => { void refresh(); }, []);
  function restorePreference(id?: string) { setSelection(id ?? models.find(model => model.default)?.id); }
  function resetDefault() {
    setSelection(models.find(model => model.default)?.id);
    return refresh(true);
  }
  // A restored withdrawn preference is still eligible for the server's approved
  // fallback decision; the visible catalogue need not contain that ID.
  return { models, selection, setSelection, restorePreference, loaded, failed, refreshing, refresh: () => refresh(), resetDefault, available: Boolean(loaded && selection && !failed && !refreshing) };
}

export function ModelPicker({ models, selection, onSelection, loaded, failed, refreshing, disabled, onRefresh }: {
  models: CatalogueModel[]; selection?: string; onSelection: (id: string) => void; loaded: boolean; failed: boolean; refreshing: boolean; disabled: boolean; onRefresh: () => void;
}) {
  const active = models.find(model => model.id === selection);
  // After a successful « Réessayer », the menu comes back in its place: the focus goes to it, not to the page.
  const retried = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!failed && retried.current) { retried.current = false; trigger.current?.focus(); } }, [failed]);
  // The list of models did not load: one line takes the place of the menu, until it comes back (DESIGN.md).
  if (loaded && failed) return <div className="chat-model-picker">
    <span className="chat-model-failure" role="status">Modèles indisponibles. <ActionButton className="gaia-inline-action" variant="ghost" size="sm" isPending={refreshing} isDisabled={disabled} onPress={() => { retried.current = true; onRefresh(); }}>Réessayer</ActionButton></span>
  </div>;
  return <div className="chat-model-picker">
    <Select value={active?.id ?? null} onChange={id => { if (id != null) onSelection(String(id)); }} isDisabled={disabled || refreshing || !models.length || failed} placeholder="Choisir un modèle">
      <Label className="chat-visually-hidden">Modèle</Label>
      <Button ref={trigger} className="chat-model-trigger"><span>Modèle :</span><SelectValue>{active?.name ?? (selection ? 'Préférence retirée' : 'Choisir un modèle')}</SelectValue><Pictogram name="chevron" /></Button>
      <Popover className="chat-model-popover" placement="top start" offset={8}>
        <ListBox items={models}>{model => <ListBoxItem id={model.id} textValue={model.name}>
          <strong>{model.name}{model.default && <span className="chat-model-default">Par défaut</span>}</strong>
          <Pictogram name="coche" className="chat-model-check" />
          <small>{model.description}</small>
          <small>Coût relatif : {model.relativeCost} crédits par {model.costUnit === 'million' ? 'million de tokens' : 'jeton'} (entrée / sortie)</small>
        </ListBoxItem>}</ListBox>
        <p>Le choix vaut pour vos prochains messages. Les réponses déjà données gardent leur modèle.</p>
      </Popover>
    </Select>
    {loaded && !active && <span role="status">{selection ? 'Préférence retirée. Un secours approuvé peut être utilisé.' : models.length ? 'Choisissez un modèle approuvé.' : 'Aucun modèle disponible.'} <RefreshButton aria-label="Actualiser le catalogue" isPending={refreshing} isDisabled={disabled} onPress={onRefresh} /></span>}
  </div>;
}

export function AnswerModelLabel({ model }: { model: AnswerModel }) {
  const perMillion = model.inputCreditsPerMillion !== undefined && model.outputCreditsPerMillion !== undefined;
  return <small className="chat-answer-model">{model.name} · {model.model} · {model.gateway}/{model.provider} · {perMillion ? `${model.inputCreditsPerMillion} / ${model.outputCreditsPerMillion} crédits par million de tokens` : `${model.inputCredits} / ${model.outputCredits} crédits par jeton`}</small>;
}
