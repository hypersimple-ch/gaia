import { requireProviderSession } from '../../lib/session';
import { ProviderConsole } from '../provider-console';
import { ModelesEditor } from './modeles-editor';
import './modeles.css';

export default async function ModelesPage() {
  const { auth, runtime } = await requireProviderSession();
  const { aiServices } = runtime;
  const allAssignments = runtime.workspaces.inferenceAssignments();
  const services = aiServices.services()
    .map(service => ({
      ...service,
      connections: aiServices.connections(service.id).map(connection => {
        const models = aiServices.models(connection.id);
        return {
          ...connection,
          discovery: aiServices.discovery(connection.id),
          models,
          // The espaces and assignments concerned (tickets #215/#218), from the mirror of pushed/read routes.
          spaces: runtime.workspaces.spacesUsing({ connectionId: connection.id }),
          assignments: allAssignments
            .filter(assignment => assignment.connectionId === connection.id)
            .map(({ slug, name, model, usage }) => ({ slug, name, model, usage })),
          modelSpaces: Object.fromEntries(models.map(model => [model.id, runtime.workspaces.spacesUsing({ connectionId: connection.id, model: model.modelId })])),
        };
      }),
    }));
  return (
    <ProviderConsole title="Modèles" csrf={auth.session.csrf} section="modeles">
      <p className="modeles-intro">Registre commun des services IA compatibles OpenAI et de leurs connexions d’inférence nommées.
        Un service se déclare une fois par son endpoint HTTPS public, qui ne change plus ensuite. Chaque connexion porte sa propre clé :
        elle est écrite une seule fois, chiffrée au repos, jamais renvoyée par une lecture et jamais envoyée ailleurs qu’à l’endpoint déclaré.</p>
      <p className="modeles-intro">Chaque connexion peut être interrogée pour découvrir les modèles que sa clé donne accès, sans génération payante.
        Seuls ces modèles peuvent être préenregistrés, avec ce que leur service publie (capacités, limites, prix publié avec sa devise et son unité) ;
        un prix non publié est indiqué « non communiqué ». Le registre commun ne porte aucun barème en crédits Gaia.
        Une découverte en panne n’efface rien ; après une découverte réussie, un modèle disparu du service est signalé et conservé :
        aucune nouvelle affectation ne peut le nommer, les affectations existantes restent. Les espaces d’entreprise concernés sont
        affichés pour chaque connexion et chaque modèle ; la suppression d’un modèle ou d’une connexion encore affectés est refusée.</p>
      <ModelesEditor csrf={auth.session.csrf} services={services} />
    </ProviderConsole>
  );
}
