SELECT
    collision_year AS year,
    COUNT(*) FILTER (WHERE severity = 'fatal') AS fatal,
    COUNT(*) FILTER (WHERE severity = 'serious') AS serious,
    COUNT(*) FILTER (WHERE severity = 'slight') AS slight
FROM collisions
GROUP BY collision_year
ORDER BY collision_year;
