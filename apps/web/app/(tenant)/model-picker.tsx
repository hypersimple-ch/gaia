"use client";

import { useEffect, useState } from 'react';
import { Button, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';
import './model-picker.css';

type CatalogueModel = { id: string; name: string; description: string; default: boolean; relativeCost: string };
export type AnswerModel = { name: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number };

export function useModelCatalogue() {
  const [models, setModels] = useState<CatalogueModel[]>([]);
  const [selection, setSelection] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  async function refresh(resetDefault = false) {
    setFailed(false);
    try {
      const response = await fetch('/api/chat/models');
      if (!response.ok) throw new Error();
      const next: CatalogueModel[] = (await response.json()).models;
      setModels(next);
      // Never choose a different engine on behalf of a collaborator whose prior choice was withdrawn.
      setSelection(current => resetDefault ? next.find(model => model.default)?.id : current ?? next.find(model => model.default)?.id);
    } catch { setFailed(true); }
    finally { setLoaded(true); }
  }
  useEffect(() => { void refresh(); }, []);
  function restorePreference(id?: string) { setSelection(id ?? models.find(model => model.default)?.id); }
  return { models, selection, setSelection, restorePreference, loaded, failed, refresh: () => refresh(), resetDefault: () => refresh(true), available: models.some(model => model.id === selection) && !failed };
}

export function ModelPicker({ models, selection, onSelection, loaded, failed, disabled, onRefresh }: {
  models: CatalogueModel[]; selection?: string; onSelection: (id: string) => void; loaded: boolean; failed: boolean; disabled: boolean; onRefresh: () => void;
}) {
  const active = models.find(model => model.id === selection);
  return <div className="chat-model-picker">
    <Select value={active?.id ?? null} onChange={id => { if (id != null) onSelection(String(id)); }} isDisabled={disabled || !models.length || failed} placeholder="Choisir un modèle">
      <Label>Modèle</Label>
      <Button className="chat-model-trigger"><SelectValue>{active?.name ?? 'Choisir un modèle'}</SelectValue><span aria-hidden="true"> ▾</span></Button>
      <Popover className="chat-model-popover">
        <ListBox items={models}>{model => <ListBoxItem id={model.id} textValue={model.name}>
          <strong>{model.name}{model.default && ' · Par défaut'}</strong>
          <small>{model.description}</small>
          <small>Coût relatif : {model.relativeCost} crédits par jeton (entrée / sortie)</small>
        </ListBoxItem>}</ListBox>
      </Popover>
    </Select>
    {loaded && (failed || !active) && <span role="status">{failed ? 'Catalogue indisponible.' : models.length ? 'Choisissez un modèle approuvé.' : 'Aucun modèle disponible.'} <Button onPress={onRefresh} isDisabled={disabled}>Actualiser</Button></span>}
  </div>;
}

export function AnswerModelLabel({ model }: { model: AnswerModel }) {
  return <small className="chat-answer-model">{model.name} · {model.model} · {model.gateway}/{model.provider} · {model.inputCredits} / {model.outputCredits} crédits par jeton</small>;
}
