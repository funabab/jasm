// What a service worker has at hand, where TypeScript's list for workers has that of an ordinary one.
interface DedicatedWorkerGlobalScopeEventMap extends ServiceWorkerGlobalScopeEventMap {}
declare const clients: Clients;
