# Exigences du site Rent Car Service

## Connexion staff depuis le site client

- Le pied de page de l’accueil public présente une entrée « Connexion staff » qui propose les choix Admin (`admin.html`), Partenaire (`partner.html`) et Chauffeur (`team.html`).
- Chaque choix ouvre le formulaire de connexion existant correspondant; aucun accès ne contourne l’authentification.
- Le tableau de bord reste accessible uniquement après authentification Supabase et validation du rôle administrateur actif déjà en place.
