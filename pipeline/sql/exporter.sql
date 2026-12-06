-- =====================================================================
-- Préparation de l'export pour le site (contrat : pipeline/CONTRAT.md)
-- Exécuté par `uv run padel exporter` sur data/padel.duckdb.
-- Les tables export_* sont ensuite recopiées telles quelles dans
-- data/export/padel.sqlite (avec les index).
--
-- RÈGLES OBLIGATOIRES : aucun joueur anonyme, aucun mineur, dans AUCUNE table.
-- =====================================================================

-- Joueurs publiables
CREATE OR REPLACE TEMP TABLE publiables AS
SELECT id_crm FROM joueurs WHERE NOT anonyme AND NOT mineur;

-- Fonction de « nettoyage » : minuscules, sans accents (é → e, ç → c…)
CREATE OR REPLACE TEMP MACRO sans_accents(texte) AS lower(strip_accents(coalesce(texte, '')));

-- 1) joueurs
CREATE OR REPLACE TABLE export_joueurs AS
SELECT
    j.id_crm,
    -- slug d'URL : prenom-nom-idcrm, en ASCII minuscule
    trim(regexp_replace(sans_accents(concat_ws(' ', j.prenom, j.nom)), '[^a-z0-9]+', '-', 'g'), '-')
        || '-' || j.id_crm                                              AS slug,
    j.nom,
    j.prenom,
    j.sexe,
    j.nationalite,
    j.club,
    j.ligue,
    j.comite,
    j.age_sportif,
    j.rang,
    j.points,
    j.nb_tournois,
    j.meilleur_rang,
    CAST(j.assimile AS INTEGER)                                         AS assimile,
    strftime(j.date_premier_classement, '%Y-%m-%d')                     AS date_premier_classement,
    strftime(j.date_dernier_classement, '%Y-%m-%d')                     AS date_dernier_classement,
    CAST(NULL AS VARCHAR)                                               AS licence,
    -- recherche : « prenom nom » en minuscules sans accents, espaces simples
    trim(regexp_replace(sans_accents(concat_ws(' ', j.prenom, j.nom)), '[^a-z0-9]+', ' ', 'g'))
                                                                        AS nom_recherche
FROM joueurs j
JOIN publiables USING (id_crm)
ORDER BY j.id_crm;

-- 2) classements (historique mois par mois)
CREATE OR REPLACE TABLE export_classements AS
SELECT
    c.id_crm,
    strftime(c.date_classement, '%Y-%m-%d') AS date_classement,
    c.sexe,
    c.rang,
    c.points,
    c.nb_tournois,
    c.evolution,
    c.club,
    c.ligue
FROM classements c
JOIN publiables USING (id_crm)
ORDER BY c.date_classement, c.sexe, c.rang, c.id_crm;

-- 3) dates de classement chargées (nb_joueurs = total officiel annoncé par l'API,
--    anonymes et mineurs compris)
CREATE OR REPLACE TABLE export_dates_classement AS
SELECT strftime(date_classement, '%Y-%m-%d') AS date_classement, sexe, nb_joueurs
FROM dates_classement
WHERE complet
ORDER BY date_classement, sexe;

-- Dernière date chargée pour chaque sexe
CREATE OR REPLACE TEMP TABLE derniere_date AS
SELECT sexe, max(date_classement) AS date_classement FROM export_classements GROUP BY sexe;

-- 4) clubs à la dernière date (joueurs publiés seulement)
CREATE OR REPLACE TABLE export_clubs AS
SELECT c.club, c.ligue, c.sexe, count(*) AS nb_joueurs
FROM export_classements c
JOIN derniere_date d USING (sexe, date_classement)
WHERE c.club IS NOT NULL AND c.club <> ''
GROUP BY ALL
ORDER BY c.club, c.sexe;

-- 5) ligues à la dernière date
CREATE OR REPLACE TABLE export_ligues AS
SELECT c.ligue, c.sexe, count(*) AS nb_joueurs
FROM export_classements c
JOIN derniere_date d USING (sexe, date_classement)
WHERE c.ligue IS NOT NULL AND c.ligue <> ''
GROUP BY ALL
ORDER BY c.ligue, c.sexe;
