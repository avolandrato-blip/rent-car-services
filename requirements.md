# Exigences du site Rent Car Service

## Connexion staff depuis le site client

- Le pied de page de l’accueil public présente une entrée « Connexion staff » qui propose les choix Admin (`admin.html`), Partenaire (`partner.html`) et Chauffeur (`team.html`).
- Chaque choix ouvre le formulaire de connexion existant correspondant; aucun accès ne contourne l’authentification.
- Le tableau de bord reste accessible uniquement après authentification Supabase et validation du rôle administrateur actif déjà en place.

## Plage des dates de départ réservables

- L’administration peut définir une première date de départ autorisée (par défaut le 15 janvier 2027) et, facultativement, une dernière date de départ; les deux bornes sont inclusives.
- Le formulaire public applique la plage aux dates de départ de toutes les périodes, l’explique au client et bloque les dates hors plage.
- Supabase vérifie également les dates de départ des réservations publiques anonymes; les réservations enregistrées et les opérations de l’équipe authentifiée ne sont pas bloquées par cette règle.
- La date de retour peut être postérieure à la dernière date de départ autorisée.
