# Livre de comptes — intégration

Le paquet contient la nouvelle page `financial.html`, son script `financial.js`, ainsi que les versions modifiées de `admin.html` et `morning-changes.js`. La migration Supabase est dans `supabase/migrations/20261216100000_financial_ledger.sql`.

## Mise en service

1. Appliquer la migration SQL dans le projet Supabase du site. Elle ajoute une table privée pour les tarifs propriétaire, mémorise le coût applicable sur les réservations, crée l’historique des versements propriétaire et ajoute la fonction sécurisée de régularisation.
2. Publier les fichiers du paquet à la racine du dépôt GitHub Pages, en conservant la migration sous `supabase/migrations/`.
3. Ouvrir l’administration, modifier chaque véhicule et renseigner ses quatre coûts propriétaire : 12 h et 24 h, avec ou sans chauffeur. Ces champs ne modifient pas les prix publics des clients.
4. Ouvrir **Finances et documents → Livre de comptes**. La page réutilise la session de connexion et réserve les données financières au super-administrateur.
5. Dans le livre de comptes, appliquer les filtres souhaités, puis sélectionner **Exporter Excel (.xlsx)** ou **Exporter PDF**. Les exports reprennent la période et la voiture sélectionnées, incluent le logo configuré (avec repli sur `images/logo.png`), la synthèse, le détail par voiture, les encaissements, les versements et le solde dû aux propriétaires. Ils distinguent la marge estimée du montant dû au propriétaire.

## Règles de calcul

- Les encaissements réels proviennent des paiements enregistrés. Les acomptes historiques sans ligne de paiement sont présentés à la date de création de la réservation, à titre de date estimée.
- Le coût propriétaire utilise les tranches de durée 12 h / 24 h, selon le mode de chauffeur de la réservation. Les coûts historiques mémorisés ne changent pas quand le tarif actuel du véhicule est modifié.
- La marge estimée est le montant facturé de la réservation moins le coût propriétaire, avant les autres charges.
- Le solde propriétaire concerne les réservations confirmées ou terminées dont la date de fin est passée, moins les versements propriétaire saisis dans la page.
- Les demandes non confirmées et les réservations annulées ne sont pas clôturées.

## Réservations échues

La page affiche d’abord le nombre et le solde des réservations échues à régulariser. Le bouton **Marquer les réservations échues comme réglées** exige une confirmation et inscrit une ligne de régularisation traçable pour compléter le montant réglé de chaque réservation. Cette ligne n’est **pas** comptée comme un encaissement réel : elle ne prouve pas qu’un paiement en espèces ou électronique a été reçu.

## Contrôles effectués

Les scripts JavaScript passent `node --check`, le diff Git ne contient pas d’erreur d’espacement et les identifiants DOM du script correspondent à la page. L’accès à la page vérifie une session active et un rôle `super_admin`; les tables et la fonction de régularisation disposent également de contrôles côté base. Les bibliothèques ExcelJS et jsPDF sont chargées depuis un CDN au moment de l’export.

**Important :** pousser le code sur GitHub ne déploie pas la migration SQL dans Supabase. Avant utilisation, appliquer `supabase/migrations/20261216100000_financial_ledger.sql` au projet Supabase relié au site.
