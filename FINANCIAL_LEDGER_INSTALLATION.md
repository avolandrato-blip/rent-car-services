# Livre de comptes — intégration

Le paquet contient la page `financial.html`, son script `financial.js` et les éléments de l’administration. Les migrations Supabase sont dans `supabase/migrations/` et doivent être appliquées dans l’ordre chronologique :

1. `20261216100000_financial_ledger.sql` — tarifs propriétaires, instantanés sur les réservations, versements et procédure de clôture.
2. `20261217065700_schedule_overdue_reservation_closure.sql` — job quotidien à 00:05, heure de Madagascar.
3. `20261217065900_restrict_overdue_reservation_closure_access.sql` — restrictions d’accès à la procédure de clôture.
4. `20261217071300_record_overdue_balances_as_received.sql` — enregistrement des soldes à l’échéance comme paiements réels, datés de la fin de location.
5. `20261217071800_fix_legacy_deposit_payment_status.sql` — prise en compte des acomptes historiques pour afficher correctement les réservations réglées.

## Mise en service

1. Appliquer les migrations SQL au projet Supabase relié au site. La planification suppose que `pg_cron` est activé.
2. Publier les fichiers du paquet à la racine du dépôt GitHub Pages, en conservant le dossier `supabase/migrations/`.
3. Dans l’administration, renseigner pour chaque véhicule les quatre coûts propriétaire : 12 h et 24 h, avec ou sans chauffeur. Ces champs ne modifient pas les prix publics des clients.
4. Ouvrir **Finances et documents → Livre de comptes**. La page réutilise la session de connexion et réserve les données financières au super-administrateur.
5. Appliquer les filtres souhaités, puis sélectionner **Exporter Excel (.xlsx)** ou **Exporter PDF**. Les exports reprennent la période et la voiture sélectionnées, le logo configuré, la synthèse, le détail par voiture, les encaissements, les versements et le solde dû aux propriétaires.

## Règles de calcul

- Les paiements saisis sont comptés à leur date réelle. Selon la règle métier confirmée par l’administrateur, le solde restant d’une réservation échue est considéré comme effectivement reçu à la fin de location; il est enregistré comme paiement réel à la date `end_at`, avec le mode **non précisé**.
- Les acomptes historiques sans ligne de paiement sont présentés à la date de création de la réservation, à titre de date estimée.
- Le coût propriétaire utilise les tranches de durée 12 h / 24 h selon le mode de chauffeur de la réservation. Les coûts historiques mémorisés ne changent pas quand le tarif actuel du véhicule est modifié.
- La marge estimée est le montant facturé de la réservation moins le coût propriétaire, avant les autres charges.
- Le solde propriétaire concerne les réservations confirmées ou terminées dont la date de fin est passée, moins les versements propriétaire saisis dans la page.
- Les demandes non confirmées et les réservations annulées ne sont pas clôturées.

## Réservations échues

Le job Supabase s’exécute chaque jour à 00:05, heure de Madagascar. Il traite les réservations confirmées ou terminées, échues, avec un solde positif. Le bouton de la page appelle la même procédure pour une exécution immédiate par un super-administrateur. Dans les deux cas, une ligne de paiement traçable est créée pour le solde restant, la date de paiement est celle de fin de location, le mode est « non précisé » et le statut de paiement de la réservation passe à `paid`.

Cette règle repose sur la confirmation de l’administrateur que tous les soldes restants concernés sont effectivement reçus à la fin de chaque location. Le job ne vérifie pas une preuve ou un mode de paiement; les exceptions éventuelles doivent être corrigées avant la clôture.

## Contrôles effectués

La page vérifie une session active et un rôle `super_admin`. L’exécution directe de la procédure est révoquée pour `anon` et `service_role`; l’appel authentifié reste protégé par le contrôle super-administrateur, tandis que le job planifié s’exécute sous `postgres`. Les bibliothèques ExcelJS et jsPDF sont chargées depuis un CDN au moment de l’export.

**Important :** pousser le code sur GitHub ne déploie pas les migrations SQL dans Supabase. Appliquer toutes les migrations pertinentes, dans l’ordre chronologique, au projet Supabase relié au site.
