# CARLYX Web App — Architecture et première livraison

## Décision
La première expérience utilisateur sera une application Web responsive. Le site est le point d'entrée principal de CARLYX. L'agent Android reste un composant secondaire, ajouté depuis l'assistant de configuration lorsque l'utilisateur veut connecter un appareil.

## Expérience cible
1. Welcome / présentation de CARLYX.
2. Diagnostic automatique des prérequis et services.
3. Création de compte et ouverture d'une session sécurisée.
4. Association facultative d'un ou plusieurs appareils via un code à usage unique.
5. Connexion guidée des fournisseurs IA et intégrations.
6. Test global, puis accès au tableau de bord.
7. Création d'une mission : objectif, questions de clarification, plan proposé, améliorations facultatives, consentement, exécution, vérification et historique.

## Architecture
- Web UI responsive servie sur le même domaine que l'API au départ.
- API Fastify existante comme backend.
- Neon/PostgreSQL pour les comptes, sessions, missions, événements, appareils et préférences.
- Android Agent comme exécuteur local distinct, associé par pairing temporaire.
- Adaptateurs externes isolés derrière des contrats et des permissions explicites.

## Sécurité impérative avant une vraie connexion navigateur
Le modèle actuel utilise un bearer API_TOKEN d'opérateur unique. Ce secret ne doit JAMAIS être livré au JavaScript, au stockage local, ni au navigateur. Avant d'activer les fonctions privées de l'interface, implémenter une authentification multi-utilisateur, des sessions serveur (cookie HttpOnly, Secure, SameSite), protection CSRF, autorisation par propriétaire des ressources, limites de débit, journalisation et révocation de sessions. Le serveur doit agir comme proxy BFF vers les routes internes.

## Première livraison
La première page web est un écran d'accueil et un diagnostic public en lecture seule. Elle ne collecte aucun secret, ne crée pas de mission, ne paire pas d'appareil et ne déclenche pas d'action. Elle affiche honnêtement les fonctionnalités encore en construction.

## Hors périmètre de cette livraison
- Exécution autonome de missions.
- Connexion d'appareils depuis le navigateur.
- OAuth et gestion de comptes.
- Automatisation de Virtual Master.
- Publication ou pilotage d'applications tierces.

## Critères d'acceptation
- Page responsive sur mobile et ordinateur.
- Aucun secret API côté client.
- Diagnostic basé sur /health et /health/ready.
- État indisponible affiché sans inventer de succès.
- Accessibilité de base : contraste, structure sémantique, boutons utilisables au clavier.

## Delivery sequence
- Web foundation: welcome page, public diagnostics, responsive layout.
- Identity: account creation, secure server-side sessions, ownership boundaries.
- Onboarding: persistent setup state, device pairing, integration setup, final diagnostics.
- Workspace: mission composer, clarification flow, approval screen, execution timeline, history.
