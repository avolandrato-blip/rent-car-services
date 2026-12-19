# Exigences du site Rent Car Service

## Connexion staff depuis le site client

- Le pied de page de l’accueil public présente une entrée « Connexion staff » qui propose les choix Admin (`admin.html`), Partenaire (`partner.html`) et Chauffeur (`team.html`).
- Chaque choix ouvre le formulaire de connexion existant correspondant; aucun accès ne contourne l’authentification.
- Le tableau de bord reste accessible uniquement après authentification Supabase et validation du rôle administrateur actif déjà en place.

## Date minimale des réservations client

- L’interface publique n’accepte les demandes que si chaque date de début de location est le 15 janvier 2027 ou après, y compris les réservations à périodes multiples.
- La date minimale est visible dans le champ de calendrier et expliquée au client; le contrôle est aussi appliqué à la soumission et côté Supabase pour empêcher le contournement.
- Cette restriction s’applique aux demandes publiques anonymes et ne bloque pas la saisie des réservations par l’équipe authentifiée.
