SELECT
    (SELECT COUNT(*) FROM collisions) AS collisions,
    (SELECT COUNT(*) FROM vehicles) AS vehicles,
    (SELECT COUNT(*) FROM casualties) AS casualties;
