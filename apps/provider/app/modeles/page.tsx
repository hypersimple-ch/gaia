import { requireProviderSession } from '../../lib/session';
import { ProviderConsole } from '../provider-console';
import { ModelesEditor } from './modeles-editor';
import './modeles.css';

export default async function ModelesPage() {
  const { auth, runtime } = await requireProviderSession();
  const services = runtime.aiServices.services()
    .map(service => ({ ...service, connections: runtime.aiServices.connections(service.id) }));
  return (
    <ProviderConsole title="Modèles" csrf={auth.session.csrf} section="modeles">
      <p className="modeles-intro">Registre commun des services IA compatibles OpenAI et de leurs connexions d’inférence nommées.
        Un service se déclare une fois par son endpoint HTTPS public, qui ne change plus ensuite. Chaque connexion porte sa propre clé :
        elle est écrite une seule fois, chiffrée au repos, jamais renvoyée par une lecture et jamais envoyée ailleurs qu’à l’endpoint déclaré.</p>
      <ModelesEditor csrf={auth.session.csrf} services={services} />
    </ProviderConsole>
  );
}
