-- =====================================================================
-- Chargement du brut Ten'Up dans DuckDB (data/padel.duckdb)
-- Exécuté par `uv run padel charger`. Tout est reconstruit à chaque fois
-- (CREATE OR REPLACE) : on peut relancer autant de fois qu'on veut.
--
-- En entrée, le script Python a déjà créé :
--   pages_brutes      : une ligne par page JSON (colonnes filename, total, joueurs[])
--                       uniquement pour les classements COMPLETS (toutes les pages)
--   dates_classement  : dates découvertes (date_classement, sexe, nb_joueurs, complet)
-- =====================================================================

-- 1) Une ligne par joueur et par page, tous les champs de l'API, sans transformation
CREATE OR REPLACE TABLE lignes_brutes AS
WITH depliees AS (
    SELECT filename, unnest(joueurs) AS j
    FROM pages_brutes
)
SELECT
    regexp_extract(filename, '/brut/([HF])/', 1)                       AS sexe,
    CAST(regexp_extract(filename, '/(\d{4}-\d{2}-\d{2})/', 1) AS DATE) AS date_classement,
    j.position                AS position,
    j.idCrm                   AS id_crm,
    trim(j.nom)               AS nom,
    trim(j.prenom)            AS prenom,
    j.classement              AS rang,
    j.classementFip           AS rang_fip,
    j.evolution               AS evolution,
    j.points                  AS points,
    j.nombreTournoisJoues     AS nb_tournois,
    j.meilleurClassement      AS meilleur_rang,
    trim(j.club)              AS club,
    trim(j.ligue)             AS ligue,
    trim(j.comite)            AS comite,
    j.ageSportif              AS age_sportif,
    j.nationalite             AS nationalite,
    j.categorieAge            AS categorie_age,
    coalesce(j.assimilation, false) AS assimile
FROM depliees;

-- 2) Classements : une ligne par joueur et par date (doublons éventuels écartés)
--    anonyme = le joueur s'est opposé à la diffusion de son nom (« Joueur anonyme » sur Ten'Up).
--    Dans l'API, cela se traduit par nom ET prénom vides (null) ; on garde aussi le libellé
--    « anonyme » par sécurité.
CREATE OR REPLACE TABLE classements AS
SELECT
    id_crm, date_classement, sexe, rang, points, nb_tournois, evolution, meilleur_rang,
    club, ligue, comite, age_sportif, nationalite, assimile,
    (coalesce(nom, '') = '' AND coalesce(prenom, '') = '')
        OR lower(concat_ws(' ', prenom, nom)) LIKE '%anonyme%' AS anonyme
FROM lignes_brutes
WHERE id_crm IS NOT NULL
QUALIFY row_number() OVER (PARTITION BY id_crm, date_classement ORDER BY position) = 1;

-- 3) Joueurs : une ligne par joueur, valeurs de sa DERNIÈRE apparition
CREATE OR REPLACE TABLE joueurs AS
WITH derniere AS (
    SELECT b.*
    FROM lignes_brutes b
    WHERE b.id_crm IS NOT NULL
    QUALIFY row_number() OVER (PARTITION BY b.id_crm ORDER BY b.date_classement DESC, b.position) = 1
),
historique AS (
    SELECT
        id_crm,
        min(date_classement) AS date_premier_classement,
        max(date_classement) AS date_dernier_classement,
        count(*)             AS nb_classements,
        bool_or(anonyme)     AS anonyme_un_jour
    FROM classements
    GROUP BY id_crm
)
SELECT
    d.id_crm, d.nom, d.prenom, d.sexe, d.nationalite, d.club, d.ligue, d.comite,
    d.age_sportif, d.rang, d.points, d.nb_tournois, d.meilleur_rang, d.assimile,
    h.date_premier_classement, h.date_dernier_classement, h.nb_classements,
    -- Règles de publication : jamais les anonymes (même une seule fois), jamais les mineurs
    -- (âge < 18 ou inconnu à la dernière apparition)
    h.anonyme_un_jour                           AS anonyme,
    coalesce(d.age_sportif < 18, true)          AS mineur
FROM derniere d
JOIN historique h USING (id_crm);
